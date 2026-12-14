import assert from "node:assert/strict";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { isProcessRuntimeError } from "node-or-bun";
import type { ProcessRunResult } from "node-or-bun";
import { processes, normal, launch, ready, stop } from "./standalone-browser.test-support.ts";
import type { ReferenceAppConfig } from "./reference-app.config.ts";
import { startReferenceApp } from "./reference-app.ts";
import { eventually } from "./replication.test-support.ts";

function requiredPath(name: string) {
  const path = process.env[name];
  assert.ok(path !== undefined && isAbsolute(path), "Explicit native fixture path required: " + name);
  return path;
}

function environment() {
  return Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
}

type Outcome = { readonly kind: "exit"; readonly result: ProcessRunResult } |
  { readonly kind: "error"; readonly error: unknown };

/** Test-only lifecycle of the exact separately qualified loopback service.
 * No changes to the ordinary Docker CLI, SDK, or production owner.
 */
function nativeServices(directory: string, config: ReferenceAppConfig, root: string) {
  const node = requiredPath("D19_SERVICE_NODE");
  const bin = requiredPath("PGBIN");
  const output = requiredPath("SYNC_QUALIFICATION_OUTPUT");
  assert.equal(process.platform, "win32");
  assert.equal(process.arch, "x64");
  assert.equal(config.postgresPort, 55432);
  assert.equal(config.powersyncPort, 8080);
  const data = join(root, "desktop-pg");
  const endpoint = "http://127.0.0.1:" + String(config.powersyncPort);
  const pgEnv = { ...environment(), PGPASSWORD: "fixture" };
  let postgres: { readonly cancel: AbortController; readonly completed: Promise<Outcome>; readonly observation: { outcome?: Outcome } } | undefined;
  let initialized = false;
  let startCount = 0;
  let active: { readonly cancel: AbortController; readonly completed: Promise<Outcome>; readonly observation: { outcome?: Outcome } } | undefined;
  async function command(name: string, args: readonly string[]) {
    const result = await processes.run({ command: join(bin, name + ".exe"), args, cwd: root,
      environment: pgEnv, timeoutMs: 60_000, strictUtf8: true });
    assert.equal(result.signal, null);
    assert.equal(result.exitCode, 0, result.stderr);
    return result.stdout;
  }
  async function prepare() {
    assert.match(await command("postgres", ["--version"]), /17\.12/u);
    const password = join(root, "desktop-pg-password.txt");
    await writeFile(password, "fixture", { flag: "wx", mode: 0o600 });
    try {
      await command("initdb", ["-D", data, "-U", "fixture", "--encoding=UTF8", "--no-locale", "--auth=scram-sha-256", "--pwfile=" + password]);
    } finally { await rm(password, { force: true }); }
    await writeFile(join(data, "postgresql.conf"),
      "\nlisten_addresses = '127.0.0.1'\nport = 55432\nwal_level = logical\nfsync = on\nfull_page_writes = on\nsynchronous_commit = on\n", { flag: "a" });
  }
  async function start() {
    assert.equal(active, undefined);
    assert.equal(postgres, undefined);
    if (!initialized) { await prepare(); }
    await mkdir(output, { recursive: true });
    // Own the actual foreground postmaster, not a daemonizing launcher
    // whose descendants retain capture pipes. The native PG control API
    // stops this exact cluster; the executor then observes the real exit.
    const pgCancel = new AbortController();
    const pgObservation: { outcome?: Outcome } = {};
    const pgCompleted = processes.run({
      command: join(bin, "postgres.exe"), args: ["-D", data], cwd: root,
      environment: pgEnv, timeoutMs: 360_000, signal: pgCancel.signal, strictUtf8: true,
    }).then((result): Outcome => {
      const outcome = { kind: "exit", result } as const; pgObservation.outcome = outcome; return outcome;
    }, (error: unknown): Outcome => {
      const outcome = { kind: "error", error } as const; pgObservation.outcome = outcome; return outcome;
    });
    postgres = { cancel: pgCancel, completed: pgCompleted, observation: pgObservation };
    await eventually(async () => {
      assert.equal(pgObservation.outcome, undefined, "Native PostgreSQL exited before readiness");
      const probe = await processes.run({ command: join(bin, "pg_isready.exe"),
        args: ["-h", "127.0.0.1", "-p", "55432", "-U", "fixture", "-d", "postgres", "-t", "2"],
        cwd: root, environment: pgEnv, timeoutMs: 5_000, strictUtf8: true });
      assert.equal(probe.signal, null);
      return probe.exitCode === 0;
    }, "foreground native PostgreSQL readiness");
    const args = ["-h", "127.0.0.1", "-p", "55432", "-U", "fixture"];
    if (!initialized) {
      await command("createdb", [...args, "fixture"]);
      await command("psql", ["-X", "-v", "ON_ERROR_STOP=1", ...args, "-d", "fixture", "-f", join(directory, "init.sql")]);
      initialized = true;
    }
    const settings = await command("psql", ["-XAt", ...args, "-d", "fixture", "-c",
      "SELECT current_setting('server_version'),current_setting('listen_addresses'),current_setting('wal_level'),current_setting('fsync')"]);
    assert.match(settings.trim(), /^17\.12.*\|127\.0\.0\.1\|logical\|on$/u);
    await writeFile(join(output, "desktop-postgres-settings.txt"), settings);
    const source = await readFile(join(directory, "service.yaml"), "utf8");
    assert.equal(source.split("pg:5432").length, 3);
    const serviceConfig = join(root, "desktop-service.yaml");
    await writeFile(serviceConfig, source.replaceAll("pg:5432", "127.0.0.1:55432").replace("path: sync-config.yaml", "path: desktop-sync-config.yaml"));
    await writeFile(join(root, "desktop-sync-config.yaml"), await readFile(join(directory, "sync-config.yaml")));
    const cancel = new AbortController();
    const observation: { outcome?: Outcome } = {};
    const completed = processes.run({
      command: node, args: [join(root, "node_modules/@powersync/service-image/lib/entry.js"), "start", "-r", "unified", "-c", serviceConfig],
      cwd: root, environment: { ...environment(), PS_CLIENT_AUTH_KEY: config.signingKey, PS_ENDPOINT: endpoint,
        POWERSYNC_CONFIG_PATH: serviceConfig }, signal: cancel.signal, timeoutMs: 240_000, strictUtf8: true,
    }).then((result): Outcome => { const outcome = { kind: "exit", result } as const; observation.outcome = outcome; return outcome; },
      (error: unknown): Outcome => { const outcome = { kind: "error", error } as const; observation.outcome = outcome; return outcome; });
    active = { cancel, completed, observation };
    startCount++;
    await eventually(async () => {
      assert.equal(observation.outcome, undefined, "Native PowerSync must stay alive during readiness");
      try {
        const response = await fetch(endpoint + "/probes/liveness", { signal: AbortSignal.timeout(2_000) });
        await response.body?.cancel();
        return response.ok;
      } catch { return false; }
    }, "actual native service liveness");
    const listener = await processes.run({ command: "pwsh", args: ["-NoProfile", "-NonInteractive", "-Command",
      "$items=@(Get-NetTCPConnection -LocalPort 8080 -State Listen); if($items.Count -ne 1 -or $items[0].LocalAddress -ne '127.0.0.1'){exit 1}; $proc=Get-Process -Id $items[0].OwningProcess; if($proc.Path -ne $env:D19_SERVICE_NODE){exit 2}; $items | Select-Object LocalAddress,LocalPort,OwningProcess | ConvertTo-Json"],
      cwd: root, environment: { ...environment(), D19_SERVICE_NODE: node }, timeoutMs: 15_000, strictUtf8: true });
    assert.equal(listener.exitCode, 0, listener.stderr);
    assert.equal(listener.signal, null);
    await writeFile(join(output, "native-service-listener-" + String(startCount) + ".json"), listener.stdout);
  }
  async function stopServices() {
    const current = active;
    try {
      if (current !== undefined) {
        const unexpected = current.observation.outcome;
        current.cancel.abort();
        const outcome = await current.completed;
        active = undefined;
        const captured = outcome.kind === "exit" ? outcome.result : isProcessRuntimeError(outcome.error) ? outcome.error.output : null;
        if (captured !== null) {
          await writeFile(join(output, "native-service-" + String(startCount) + ".stdout"), captured.stdout);
          await writeFile(join(output, "native-service-" + String(startCount) + ".stderr"), captured.stderr);
        }
        assert.equal(unexpected, undefined, "Native service was not alive before intentional cancellation");
        assert.equal(outcome.kind, "error");
        assert.ok(isProcessRuntimeError(outcome.error));
        assert.equal(outcome.error.code, "cancelled");
        assert.equal(outcome.error.facts.incompleteCustody, false);
        assert.ok(outcome.error.facts.observedExit !== undefined && outcome.error.facts.observedExit !== null);
        await assert.rejects(fetch(endpoint + "/probes/liveness", { signal: AbortSignal.timeout(2_000) }));
      }
    } finally {
      const pg = postgres;
      if (pg !== undefined) {
        let stopFailure: unknown;
        try {
          assert.equal(pg.observation.outcome, undefined, "Native postmaster was not alive before shutdown");
          await command("pg_ctl", ["stop", "-D", data, "-w", "-t", "30", "-m", "fast"]);
        } catch (failure) {
          stopFailure = failure;
          pg.cancel.abort();
        }
        const outcome = await pg.completed;
        postgres = undefined;
        const captured = outcome.kind === "exit" ? outcome.result : isProcessRuntimeError(outcome.error) ? outcome.error.output : null;
        if (captured !== null) {
          await writeFile(join(output, "native-postgres-" + String(startCount) + ".stdout"), captured.stdout);
          await writeFile(join(output, "native-postgres-" + String(startCount) + ".stderr"), captured.stderr);
        }
        if (stopFailure !== undefined) { throw stopFailure; }
        assert.equal(outcome.kind, "exit");
        assert.equal(outcome.result.exitCode, 0, outcome.result.stderr);
        assert.equal(outcome.result.signal, null);
        assert.equal(outcome.result.facts.incompleteCustody, false);
        await assert.rejects(stat(join(data, "postmaster.pid")), { code: "ENOENT" });
      }
    }
  }
  return {
    startServices: start,
    stopServices,
    async startOwner() {
      // Same ordinary reference owner implementation. Browser assets are built
      // by the exact outside-workspace independent Notes install.
      const source = await readFile(join(import.meta.dirname, "reference-app.ts"));
      assert.deepEqual(await readFile(join(directory, "reference-app.ts")), source);
      const app = await startReferenceApp({
        assetsDirectory: join(directory, "dist"), targetId: config.targetId,
        databaseUrl: "postgresql://fixture:fixture@127.0.0.1:55432/fixture", powersyncEndpoint: endpoint,
        signingKey: Buffer.from(config.signingKey, "base64url"), port: config.port,
      });
      return { url: app.url, session: app.session, noteId: app.noteId,
        async close() { await app.close(); await assert.rejects(fetch(app.url, { signal: AbortSignal.timeout(2_000) })); } };
    },
  };
}

/** One Notes journey, two test-only ways to own the actual services. */
export function desktopTopology(directory: string, config: ReferenceAppConfig) {
  const root = process.env.SYNC_NATIVE_SERVICE_ROOT;
  if (root !== undefined) { assert.ok(isAbsolute(root)); return nativeServices(directory, config, root); }
  return {
    startServices: async () => { await normal(directory, "services:up"); },
    stopServices: async () => { await normal(directory, "services:down"); },
    async startOwner() {
      const app = launch(directory);
      try {
        const running = await ready(directory, app);
        return { ...running, close: () => stop(directory, app, running.url) };
      } catch (failure) { await stop(directory, app); throw failure; }
    },
  };
}
