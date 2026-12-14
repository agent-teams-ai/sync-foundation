import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { test } from "node:test";
import { _electron as electron } from "playwright";
import type { ElectronApplication } from "playwright";
import { serveBrowserReference } from "./browser-build.ts";
import { normal, processes, textIs, digest } from "./standalone-browser.test-support.ts";
import { flowEvidence } from "./replication.test-support.ts";

async function open(executablePath: string, url: string, profile: string, offline: boolean) {
  const application = await electron.launch({
    executablePath, args: [], chromiumSandbox: true, timeout: 60_000,
    env: { ...process.env, SYNC_DESKTOP_URL: url, SYNC_DESKTOP_PROFILE: profile,
      SYNC_DESKTOP_OFFLINE: offline ? "1" : "0" },
  });
  try {
    const page = await application.firstWindow();
    await textIs(page, "app-version", "v2");
    assert.equal(page.url(), url);
    const witness = await application.evaluate(({ app, BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (window === undefined) { throw new Error("Missing native renderer"); }
      const preferences = window.webContents.getLastWebPreferences();
      return {
        packaged: app.isPackaged, appPath: app.getAppPath(), version: process.versions.electron,
        platform: process.platform, arch: process.arch, rendererPid: window.webContents.getOSProcessId(),
        noSandbox: app.commandLine.hasSwitch("no-sandbox"), sandboxConfigured: preferences?.sandbox === true,
        contextIsolation: preferences?.contextIsolation === true, nodeIntegration: preferences?.nodeIntegration === true,
      };
    });
    assert.equal(witness.packaged, true);
    assert.equal(witness.version, "44.10.1");
    assert.deepEqual([witness.platform, witness.arch], [process.platform, process.arch]);
    assert.match(witness.appPath.replaceAll("\\", "/"), /\/resources\/app$/iu);
    assert.equal(witness.noSandbox, false);
    assert.equal(witness.sandboxConfigured, true);
    assert.equal(witness.contextIsolation, true);
    assert.equal(witness.nodeIntegration, false);
    assert.ok(Number.isSafeInteger(witness.rendererPid) && witness.rendererPid > 1);
    assert.equal(await page.evaluate(() => "syncFixture" in globalThis || "require" in globalThis || "process" in globalThis), false);
    assert.equal(await page.getByLabel("Title", { exact: true }).isDisabled(), true);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    return { application, page, witness };
  } catch (error) { await application.close(); throw error; }
}

async function close(application: ElectronApplication) {
  const child = application.process();
  await application.close();
  assert.equal(child.exitCode, 0);
  assert.equal(child.signalCode, null);
}

async function refuse(executable: string, url: string, profile: string, reason: string) {
  const environment = Object.fromEntries(Object.entries(process.env)
    .filter((entry): entry is [string, string] => entry[1] !== undefined));
  const result = await processes.run({ command: executable, args: [], cwd: profile, timeoutMs: 30_000,
    strictUtf8: true, environment: { ...environment, SYNC_DESKTOP_URL: url, SYNC_DESKTOP_PROFILE: profile,
      SYNC_DESKTOP_OFFLINE: "1" } });
  assert.equal(result.exitCode, 1);
  assert.equal(result.signal, null);
  assert.ok(result.stderr.includes("Sync desktop startup refused or failed: " + reason),
    "Expected the actual packaged Host boundary, not a launch timeout");
}

// Shell qualification only. No fabricated account, projection, receipt or backend.
await test("native packaged Notes shell reopens cold without an owner and refuses profile rebinding",
  { timeout: 240_000 }, async t => {
    const executable = process.env.SYNC_DESKTOP_EXECUTABLE;
    const directory = process.env.SYNC_EXAMPLE_DIRECTORY;
    assert.ok(executable !== undefined && isAbsolute(executable) && directory !== undefined && isAbsolute(directory));
    assert.ok((process.platform === "win32" && process.arch === "x64") ||
      (process.platform === "darwin" && process.arch === "arm64"));
    const root = await mkdtemp(join(tmpdir(), "sync-desktop-shell-"));
    const profile = join(root, "profile");
    await mkdir(profile);
    let active: ElectronApplication | undefined;
    let server: Awaited<ReturnType<typeof serveBrowserReference>> | undefined;
    t.after(async () => {
      try { await active?.close(); }
      finally { try { await server?.close(); } finally { await rm(root, { recursive: true, force: true }); } }
    });
    const frozenLock = await readFile(join(directory, "pnpm-lock.yaml"));
    await normal(directory, "init");
    await normal(directory, "build");
    let authorityCalls = 0;
    server = await serveBrowserReference(join(directory, "dist"), (_request, response) => {
      authorityCalls++;
      response.writeHead(503).end();
    }, { port: 0 });
    const url = server.url;
    const first = await open(executable, url, profile, false);
    active = first.application;
    const originFile = join(profile, "sync-desktop-origin");
    const binding = await readFile(originFile, "utf8");
    assert.equal(binding, new URL(url).origin + "\n");
    await refuse(executable, url, profile, "Desktop profile is already open");
    await close(first.application);
    active = undefined;
    await server.close();
    server = undefined;
    await assert.rejects(fetch(url, { signal: AbortSignal.timeout(5_000) }));
    const otherOrigin = new URL(url);
    otherOrigin.port = otherOrigin.port === "9" ? "10" : "9";
    await refuse(executable, otherOrigin.href, profile, "Desktop profile belongs to a different origin");
    assert.equal(await readFile(originFile, "utf8"), binding);
    const second = await open(executable, url, profile, true);
    active = second.application;
    // Cold reopen and service-worker control were already proven before
    // changing Playwright's context flag; Electron's session network
    // emulation does not consistently update navigator.onLine on Windows.
    await second.application.context().setOffline(true);
    await second.page.waitForFunction(() => !navigator.onLine);
    await assert.rejects(fetch(url, { signal: AbortSignal.timeout(5_000) }));
    assert.equal(await second.page.evaluate(async endpoint => {
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(5_000) });
        await response.body?.cancel();
        return "reachable";
      } catch { return "unreachable"; }
    }, new URL("/reference-build.json?cold-shell-probe=1", url).href), "unreachable");
    await textIs(second.page, "app-version", "v2");
    await close(second.application);
    active = undefined;
    assert.equal(authorityCalls, 0);
    assert.deepEqual(await readFile(join(directory, "pnpm-lock.yaml")), frozenLock);
    await flowEvidence(t, "packaged-native-desktop-shell", {
      ...second.witness, shellColdOfflineReopen: true, concurrentProfileRefused: true,
      otherOriginRefused: true, authorityCalls, frozenExampleLock: true,
      sdkArchiveSha256: digest(await readFile(join(directory, "artifacts/sync-foundation.tgz"))),
      nativeProcessExit: true, ownerAndReplicationQualified: false, osSandboxTokenInspected: false,
      productionDistribution: false,
    });
  });
