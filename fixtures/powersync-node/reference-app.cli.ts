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

async function services(config: ReferenceAppConfig, up: boolean, recoveryOnly = false) {
  const cancellation = new AbortController();
  const cancel = () => { cancellation.abort(); };
  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);
  try {
    if (!up) { await docker(config, ["down"], cancellation.signal); return; }
    try {
      if (recoveryOnly) {
        await docker(config, ["stop", "powersync"], cancellation.signal);
        await docker(config, ["up", "--detach", "--wait", "--wait-timeout", "90", "pg"], cancellation.signal);
      } else {
        await docker(config, ["up", "--detach", "--wait", "--wait-timeout", "90"], cancellation.signal);
        await live(config, cancellation.signal);
      }
    } catch (failure) {
      // Release only this example's services; ordinary cleanup never removes data.
      try { await docker(config, ["down"]); }
      catch (cleanupFailure) {
        throw new AggregateError([failure, cleanupFailure], "Example service startup and cleanup failed", { cause: cleanupFailure });
      }
      throw failure;
    }
    process.stdout.write(recoveryOnly ? "Recovery-only PostgreSQL is ready; original replication is stopped.\n"
      : "Example services are ready; PostgreSQL data is retained across services:down.\n");
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}

async function start(config: ReferenceAppConfig, profile: ReferenceAppProfile, database: string) {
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
      databaseUrl: "postgresql://fixture:fixture@127.0.0.1:" + String(config.postgresPort) + "/" + database,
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

function launchProfile(action: string, args: readonly string[]): { profile: ReferenceAppProfile; database: string } {
  if (args.length === 0) { return { profile: "legacy", database: "fixture" }; }
  if ((action === "build" || action === "start") && args.length === 1 && args[0] === "--multi-tab") {
    return { profile: "multi-tab", database: "fixture" };
  }
  if ((action === "build" || action === "services:up") && args.length === 1 && args[0] === "--recovery-only") {
    return { profile: "recovery-only", database: "fixture" };
  }
  const database = args[2];
  if (action === "start" && args.length === 3 && args[0] === "--recovery-only" && args[1] === "--restored-database" &&
      database !== undefined && /^reference_restore_[0-9a-f]{32}$/u.test(database)) {
    return { profile: "recovery-only", database };
  }
  throw new Error("Use init configuration flags, build/start --multi-tab, or build --recovery-only and start --recovery-only --restored-database reference_restore_<32 hex>");
}

async function main() {
  const [action, ...args] = process.argv.slice(2);
  if (action === undefined) { throw new Error("Use init, build, services:up, start or services:down"); }
  if (action === "init") {
    const config = await initializeReferenceApp(directory, args);
    process.stdout.write("Prepared " + config.projectName + "; app port " + String(config.port) + ". Target and keys are retained locally.\n");
    return;
  }
  const { profile, database } = launchProfile(action, args);
  const config = await readReferenceAppConfig(directory);
  switch (action) {
    case "build":
      await buildBrowserReference(join(directory, "dist"), 2, { profile, targetId: config.targetId, diagnostics: false });
      process.stdout.write("Built the offline app, worker and WASM for the configured Target.\n");
      return;
    case "services:up": await services(config, true, profile === "recovery-only"); return;
    case "services:down": await services(config, false); return;
    case "start": await start(config, profile, database); return;
    default: throw new Error("Use init, build, services:up, start or services:down");
  }
}

await main();
