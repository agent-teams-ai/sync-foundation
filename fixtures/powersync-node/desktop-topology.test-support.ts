import assert from "node:assert/strict";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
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

function nativePostgres(root: string, bin: string, data: string, output: string, windows: boolean) {
  const pgEnv = { ...environment(), PGPASSWORD: "fixture" };
  // The Windows runner step owns pg_ctl itself. It uses PostgreSQL's
  // normal restricted-token launcher, without wrapping a daemonizing
  // command in an executor that expects all inherited pipes to close.
  let sequence = 0;
  const control = join(root, "pg-control");
  async function windowsPgControl(action: "start" | "stop") {
    const key = "pg-" + String(++sequence) + "-" + action;
    const request = join(control, key + ".request");
    await writeFile(request + ".tmp", action, { flag: "wx" });
    await rename(request + ".tmp", request);
    let reply: string | undefined;
    await eventually(async () => {
      try { reply = await readFile(join(control, key + ".done"), "utf8"); return true; }
      catch (failure) {
        if (!(failure instanceof Error && "code" in failure && failure.code === "ENOENT")) { throw failure; }
        return false;
      }
    }, "runner-owned native pg_ctl " + action);
    assert.equal(reply?.trim(), "ok", "Native PostgreSQL control did not succeed");
  }
  async function command(name: string, args: readonly string[]) {
    const result = await processes.run({ command: join(bin, name + (windows ? ".exe" : "")), args, cwd: root,
      environment: pgEnv, timeoutMs: 60_000, strictUtf8: true });
    assert.equal(result.signal, null);
    assert.equal(result.exitCode, 0, result.stderr);
    return result.stdout;
  }
  let macPostmaster: { readonly cancel: AbortController; readonly completed: Promise<Outcome>; readonly observation: { outcome?: Outcome } } | undefined;
  async function macPgControl(action: "start" | "stop", startCount: number) {
    assert.equal(process.platform, "darwin");
    if (action === "start") {
      assert.equal(macPostmaster, undefined);
      const cancel = new AbortController();
      const observation: { outcome?: Outcome } = {};
      const completed = processes.run({
        command: join(bin, "postgres"), args: ["-D", data], cwd: root,
        environment: pgEnv, signal: cancel.signal, timeoutMs: 360_000, strictUtf8: true,
      }).then((result): Outcome => {
        const outcome = { kind: "exit", result } as const; observation.outcome = outcome; return outcome;
      }, (error: unknown): Outcome => {
        const outcome = { kind: "error", error } as const; observation.outcome = outcome; return outcome;
      });
      macPostmaster = { cancel, completed, observation };
      try {
        await eventually(async () => {
          assert.equal(observation.outcome, undefined, "macOS postmaster exited before readiness");
          const result = await processes.run({ command: join(bin, "pg_isready"), args: ["-h", "127.0.0.1", "-p", "55432", "-t", "2"],
            cwd: root, environment: pgEnv, timeoutMs: 5_000, strictUtf8: true });
          assert.equal(result.signal, null);
          return result.exitCode === 0;
        }, "macOS foreground PostgreSQL readiness");
      } catch (error) {
        cancel.abort(); await completed; macPostmaster = undefined; throw error;
      }
      return;
    }
    const current = macPostmaster;
    assert.ok(current !== undefined);
    try {
      assert.equal(current.observation.outcome, undefined, "Native postmaster was not alive before shutdown");
      await command("pg_ctl", ["stop", "-D", data, "-w", "-t", "30", "-m", "fast"]);
      const outcome = await current.completed;
      assert.equal(outcome.kind, "exit");
      assert.equal(outcome.result.exitCode, 0, outcome.result.stderr);
      assert.equal(outcome.result.signal, null);
      assert.equal(outcome.result.facts.incompleteCustody, false);
      await writeFile(join(output, "native-postgres-" + String(startCount) + ".stderr"), outcome.result.stderr);
    } finally {
      if (current.observation.outcome === undefined) { current.cancel.abort(); await current.completed; }
      macPostmaster = undefined;
    }
  }
  return {
    command,
    control: (action: "start" | "stop", startCount: number) => {
      return windows ? windowsPgControl(action) : macPgControl(action, startCount);
    },
  };
}

/** Test-only lifecycle of the exact separately qualified loopback service.
 * No changes to the ordinary Docker CLI, SDK, or production owner.
 */
function nativeServices(directory: string, config: ReferenceAppConfig, root: string) {
  const node = requiredPath("D19_SERVICE_NODE");
  const bin = requiredPath("PGBIN");
  const output = requiredPath("SYNC_QUALIFICATION_OUTPUT");
  const windows = process.platform === "win32";
  assert.ok(windows || process.platform === "darwin");
  assert.equal(process.arch, windows ? "x64" : "arm64");
  assert.equal(config.postgresPort, 55432);
  assert.equal(config.powersyncPort, 8080);
  const data = join(root, "desktop-pg");
  const endpoint = "http://127.0.0.1:" + String(config.powersyncPort);
  const { command, control: pgControl } = nativePostgres(root, bin, data, output, windows);
  let pgActive = false;
  let initialized = false;
  let startCount = 0;
  let active: { readonly cancel: AbortController; readonly completed: Promise<Outcome>; readonly observation: { outcome?: Outcome } } | undefined;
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
    assert.equal(pgActive, false);
    if (!initialized) { await prepare(); }
    await mkdir(output, { recursive: true });
    await pgControl("start", startCount);
    pgActive = true;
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
    if (windows) {
      const listener = await processes.run({ command: "pwsh", args: ["-NoProfile", "-NonInteractive", "-Command",
        "$items=@(Get-NetTCPConnection -LocalPort 8080 -State Listen); if($items.Count -ne 1 -or $items[0].LocalAddress -ne '127.0.0.1'){exit 1}; $proc=Get-Process -Id $items[0].OwningProcess; if($proc.Path -ne $env:D19_SERVICE_NODE){exit 2}; $items | Select-Object LocalAddress,LocalPort,OwningProcess | ConvertTo-Json"],
        cwd: root, environment: { ...environment(), D19_SERVICE_NODE: node }, timeoutMs: 15_000, strictUtf8: true });
      assert.equal(listener.exitCode, 0, listener.stderr);
      assert.equal(listener.signal, null);
      await writeFile(join(output, "native-service-listener-" + String(startCount) + ".json"), listener.stdout);
    } else {
      // Observe the actual native listener and its owning executable, not a
      // configured URL. Refuse wildcard binds and a preexisting service.
      const listener = await processes.run({ command: "/usr/sbin/lsof",
        args: ["-nP", "-iTCP:8080", "-sTCP:LISTEN", "-Fpcn"], cwd: root,
        environment: environment(), timeoutMs: 15_000, strictUtf8: true });
      assert.equal(listener.exitCode, 0, listener.stderr);
      assert.equal(listener.signal, null);
      const rows = listener.stdout.trim().split("\n");
      const pids = rows.filter(row => row.startsWith("p"));
      assert.equal(pids.length, 1);
      const pid = pids[0]?.slice(1);
      assert.ok(pid !== undefined && /^\d+$/u.test(pid));
      assert.deepEqual(rows.filter(row => row.startsWith("n")), ["n127.0.0.1:8080"]);
      const executable = await processes.run({ command: "/bin/ps", args: ["-p", pid, "-o", "comm="],
        cwd: root, environment: environment(), timeoutMs: 5_000, strictUtf8: true });
      assert.equal(executable.exitCode, 0);
      assert.equal(executable.stdout.trim(), node);
      await writeFile(join(output, "native-service-listener-" + String(startCount) + ".json"),
        JSON.stringify({ pid, address: "127.0.0.1", port: 8080, executable: executable.stdout.trim() })+"\n");
    }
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
        assert.notEqual(outcome.error.facts.observedExit, null);
        await assert.rejects(fetch(endpoint + "/probes/liveness", { signal: AbortSignal.timeout(2_000) }));
      }
    } finally {
      if (pgActive) {
        await pgControl("stop", startCount);
        pgActive = false;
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
