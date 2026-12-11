import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createProcessExecutor } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";
import { buildBrowserReference } from "./browser-build.ts";
import { initializeReferenceApp, readReferenceAppConfig, referenceComposeArgs, referenceServiceEnvironment } from "./reference-app.config.ts";
import type { ReferenceAppConfig } from "./reference-app.config.ts";
import { startReferenceApp } from "./reference-app.ts";
import type { ReferenceAppProfile } from "./reference-app.ts";

const directory = import.meta.dirname;
const processes = createProcessExecutor(createNodeProcessAdapter());
const closedMarker = "SYNC_REFERENCE_APP_CLOSED";

async function docker(config: ReferenceAppConfig, args: readonly string[], signal?: AbortSignal) {
  const result = await processes.run({
    command: "docker", args: [...referenceComposeArgs(config), ...args], cwd: directory,
    environment: await referenceServiceEnvironment(directory, config), timeoutMs: 180_000, strictUtf8: true,
    ...(signal === undefined ? {} : { signal }),
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if (result.exitCode !== 0 || result.signal !== null) { throw new Error("The scoped Docker service command failed"); }
}

async function live(config: ReferenceAppConfig, signal: AbortSignal) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    try {
      const response = await fetch("http://127.0.0.1:" + String(config.powersyncPort) + "/probes/liveness", {
        signal: AbortSignal.any([signal, AbortSignal.timeout(2_000)]),
      });
      await response.body?.cancel();
      if (response.ok) { return; }
    } catch { signal.throwIfAborted(); }
    await delay(500, undefined, { signal });
  }
  throw new Error("The scoped PowerSync service did not become ready within 90 seconds");
}

async function services(config: ReferenceAppConfig, up: boolean) {
  const cancellation = new AbortController();
  const cancel = () => { cancellation.abort(); };
  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);
  try {
    if (!up) { await docker(config, ["down"], cancellation.signal); return; }
    try {
      await docker(config, ["up", "--detach", "--wait", "--wait-timeout", "90"], cancellation.signal);
      await live(config, cancellation.signal);
    } catch (failure) {
      // Release only this example's services; ordinary cleanup never removes data.
      try { await docker(config, ["down"]); }
      catch (cleanupFailure) {
        throw new AggregateError([failure, cleanupFailure], "Example service startup and cleanup failed", { cause: cleanupFailure });
      }
      throw failure;
    }
    process.stdout.write("Example services are ready; PostgreSQL data is retained across services:down.\n");
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}

async function start(config: ReferenceAppConfig, profile: ReferenceAppProfile) {
  const path = join(directory, ".local", "run.json");
  const runId = randomUUID();
  const stopped = Promise.withResolvers<void>();
  const stopState = { requested: false };
  const requestStop = () => { stopState.requested = true; stopped.resolve(); };
  process.on("SIGINT", requestStop);
  process.on("SIGTERM", requestStop);
  let app: Awaited<ReturnType<typeof startReferenceApp>> | undefined;
  let acquired = false;
  let failed: { readonly error: unknown } | undefined;
  try {
    try {
      await writeFile(path, JSON.stringify({ format: 1, state: "starting", runId, pid: process.pid }) + "\n", { flag: "wx", mode: 0o600 });
    } catch (failure) {
      if (failure instanceof Error && "code" in failure && failure.code === "EEXIST") {
        throw new Error("An example run is already recorded. Stop the active app first; after an unclean stop, confirm the old process is gone before removing only .local/run.json. Keep the configuration and database.", { cause: failure });
      }
      throw failure;
    }
    acquired = true;
    app = await startReferenceApp({
      assetsDirectory: join(directory, "dist"), targetId: config.targetId, profile,
      databaseUrl: "postgresql://fixture:fixture@127.0.0.1:" + String(config.postgresPort) + "/fixture",
      powersyncEndpoint: "http://127.0.0.1:" + String(config.powersyncPort),
      signingKey: Buffer.from(config.signingKey, "base64url"), port: config.port,
    });
    if (!stopState.requested) {
      const ready = {
        format: 1, state: "running", runId, pid: process.pid, url: app.url,
        session: app.session, otherSession: app.otherSession, noteId: app.noteId, otherNoteId: app.otherNoteId,
      };
      await writeFile(path, JSON.stringify(ready, null, 2) + "\n", { mode: 0o600 });
      process.stdout.write("Open " + app.url + "\nTest session: " + app.session + "\nNote ID: " + app.noteId + "\n" +
        "Stop this foreground app with Ctrl-C, then run pnpm services:down.\n");
    }
    await stopped.promise;
  } catch (error) { failed = { error }; }
  const cleanupFailures: unknown[] = [];
  try { await app?.close(); } catch (failure) { cleanupFailures.push(failure); }
  if (acquired && cleanupFailures.length === 0) {
    try { await rm(path); } catch (failure) { cleanupFailures.push(failure); }
  }
  process.off("SIGINT", requestStop);
  process.off("SIGTERM", requestStop);
  if (cleanupFailures.length > 0) {
    throw new AggregateError([...(failed === undefined ? [] : [failed.error]), ...cleanupFailures], "Example app cleanup did not finish");
  }
  if (failed !== undefined) { throw failed.error; }
  process.stdout.write(closedMarker + "\n");
}

async function main() {
  const [action, ...args] = process.argv.slice(2);
  if (action === undefined) { throw new Error("Use init, build, services:up, start or services:down"); }
  if (action === "init") {
    const config = await initializeReferenceApp(directory, args);
    process.stdout.write("Prepared " + config.projectName + "; app port " + String(config.port) + ". Target and keys are retained locally.\n");
    return;
  }
  const shared = (action === "build" || action === "start") && args.length === 1 && args[0] === "--multi-tab";
  if (args.length !== 0 && !shared) { throw new Error("Only init accepts configuration flags; build/start accept --multi-tab"); }
  const profile: ReferenceAppProfile = shared ? "multi-tab" : "legacy";
  const config = await readReferenceAppConfig(directory);
  switch (action) {
    case "build":
      await buildBrowserReference(join(directory, "dist"), 2, { profile, targetId: config.targetId, diagnostics: false });
      process.stdout.write("Built the offline app, worker and WASM for the configured Target.\n");
      return;
    case "services:up": await services(config, true); return;
    case "services:down": await services(config, false); return;
    case "start": await start(config, profile); return;
    default: throw new Error("Use init, build, services:up, start or services:down");
  }
}

await main();
