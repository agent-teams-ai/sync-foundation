import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { test } from "node:test";
import { _electron as electron } from "playwright";
import type { ElectronApplication, Page } from "playwright";
import { press } from "./browser-recovery.test-support.ts";
import { readReferenceAppConfig } from "./reference-app.config.ts";
import { normal, ownerSnapshot, textIs, processes, record, digest } from "./standalone-browser.test-support.ts";
import { desktopTopology } from "./desktop-topology.test-support.ts";
import { flowEvidence } from "./replication.test-support.ts";

async function openDesktop(executablePath: string, url: string, profile: string, offline: boolean) {
  const application = await electron.launch({
    executablePath, args: [], chromiumSandbox: true,
    env: { ...process.env, SYNC_DESKTOP_URL: url, SYNC_DESKTOP_PROFILE: profile,
      SYNC_DESKTOP_OFFLINE: offline ? "1" : "0" },
    timeout: 60_000,
  });
  try {
    const page = await application.firstWindow();
    await textIs(page, "app-version", "v2");
    assert.equal(page.url(), url, "Packaged Host must load the ordinary offline-capable Notes page");
    const witness = await application.evaluate(({ app, BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (window === undefined) { throw new Error("Missing packaged renderer"); }
      const rendererPid = window.webContents.getOSProcessId();
      const metrics = app.getAppMetrics().find(metric => metric.pid === rendererPid);
      // Pinned Electron TEST introspection only: the runtime method is not
      // part of its public WebContents declaration. Refuse missing or invalid
      // observations; OS sandbox is independently witnessed by process metrics.
      const contents = window.webContents;
      const readPreferences: unknown = Reflect.get(contents, "getLastWebPreferences");
      if (typeof readPreferences !== "function") { throw new Error("Missing pinned renderer preferences witness"); }
      const preferences: unknown = Reflect.apply(readPreferences, contents, []);
      if (typeof preferences !== "object" || preferences === null ||
          !("sandbox" in preferences) || !("contextIsolation" in preferences) || !("nodeIntegration" in preferences)) {
        throw new Error("Invalid pinned renderer preferences witness");
      }
      return { packaged: app.isPackaged, appPath: app.getAppPath(), version: process.versions.electron,
        platform: process.platform, arch: process.arch, rendererPid, noSandbox: app.commandLine.hasSwitch("no-sandbox"),
        sandbox: preferences.sandbox === true, contextIsolation: preferences.contextIsolation === true,
        nodeIntegration: preferences.nodeIntegration === true, osSandbox: metrics?.sandboxed, integrity: metrics?.integrityLevel };
    });
    assert.equal(witness.packaged, true, "Use the assembled native application, not Electron development launch");
    assert.equal(witness.version, "44.10.1");
    assert.match(witness.appPath.replaceAll("\\", "/"), /\/resources\/app$/iu);
    assert.deepEqual([witness.platform, witness.arch], [process.platform, process.arch]);
    assert.equal(witness.sandbox, true);
    assert.equal(witness.contextIsolation, true);
    assert.equal(witness.nodeIntegration, false);
    assert.equal(witness.noSandbox, false);
    assert.ok(Number.isSafeInteger(witness.rendererPid) && witness.rendererPid > 1);
    // Actual OS-level witness, not merely configured BrowserWindow preferences.
    if (process.platform === "linux") {
      const nativeStatus = await readFile("/proc/" + String(witness.rendererPid) + "/status", "utf8");
      assert.match(nativeStatus, /^NoNewPrivs:\s*1$/mu);
      assert.match(nativeStatus, /^Seccomp:\s*2$/mu);
    } else {
      assert.equal(witness.osSandbox, true);
      if (process.platform === "win32") { assert.ok(witness.integrity === "low" || witness.integrity === "untrusted"); }
    }
    assert.equal(await page.evaluate(() => "syncFixture" in globalThis || "require" in globalThis || "process" in globalThis), false);
    return { application, page, witness };
  } catch (failure) { await application.close(); throw failure; }
}

// A non-precached asset is served by the ordinary HTTP owner, not Workbox.
async function transportProbe(page: Page, base: string) {
  const url = new URL("/reference-build.json", base);
  url.searchParams.set("probe", randomUUID());
  return page.evaluate(async (endpoint) => {
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(5_000) });
      await response.body?.cancel();
      return response.status;
    } catch { return "unreachable"; }
  }, url.href);
}

// Run the actual packaged executable without Playwright's debugger. Refusal
// must be a clean native exit, not a launch timeout or forced termination.
async function refusedDesktop(executable: string, url: string, profile: string, reason: string) {
  const environment = Object.fromEntries(Object.entries(process.env)
    .filter((entry): entry is [string, string] => entry[1] !== undefined));
  const result = await processes.run({
    command: executable, args: [], cwd: profile, timeoutMs: 30_000, strictUtf8: true,
    environment: { ...environment, SYNC_DESKTOP_URL: url, SYNC_DESKTOP_PROFILE: profile, SYNC_DESKTOP_OFFLINE: "1" },
  });
  assert.equal(result.signal, null);
  assert.equal(result.exitCode, 1);
  assert.ok(result.stderr.includes("Sync desktop startup refused or failed: " + reason + "\n"),
    "Refusal must come from the expected native Host boundary");
}

async function closeDesktop(application: ElectronApplication) {
  const child = application.process();
  await application.close();
  assert.equal(child.exitCode, 0, "Actual native app exits cleanly");
  assert.equal(child.signalCode, null);
}

await test("installed standalone Notes UI survives a packaged Electron cold offline restart", { timeout: 360_000 }, async (t) => {
  const executable = process.env.SYNC_DESKTOP_EXECUTABLE;
  const directory = process.env.SYNC_EXAMPLE_DIRECTORY;
  assert.ok(executable !== undefined && isAbsolute(executable) && directory !== undefined && isAbsolute(directory));
  const root = await mkdtemp(join(tmpdir(), "sync-desktop-reference-"));
  const profile = join(root, "profile");
  await mkdir(profile);
  let desktop: ElectronApplication | undefined;
  let topology: ReturnType<typeof desktopTopology> | undefined;
  let backend: Awaited<ReturnType<ReturnType<typeof desktopTopology>["startOwner"]>> | undefined;
  let ownsServices = false;
  t.after(async () => {
    try { if (desktop !== undefined) { await desktop.close(); } }
    finally {
      try { await backend?.close(); }
      finally {
        try { if (ownsServices) { await topology?.stopServices(); } }
        finally { await rm(root, { recursive: true, force: true }); }
      }
    }
  });
  const frozenLock = await readFile(join(directory, "pnpm-lock.yaml"));
  await normal(directory, "init", process.env.SYNC_NATIVE_SERVICE_ROOT === undefined ? [] :
    ["--postgres-port", "55432", "--powersync-port", "8080"]);
  const config = await readReferenceAppConfig(directory);
  await normal(directory, "build");
  topology = desktopTopology(directory, config);
  ownsServices = true;
  await topology.startServices();
  backend = await topology.startOwner();
  const running = backend;
  const first = await openDesktop(executable, running.url, profile, false);
  desktop = first.application;
  const pageErrors: string[] = [];
  first.page.on("pageerror", (error) => { pageErrors.push(error.message); });
  await first.page.getByLabel("Test session").fill(running.session);
  await press(first.page, "open-account");
  await press(first.page, "connect");
  await first.page.getByLabel("Note ID").fill(running.noteId);
  await press(first.page, "select-note");
  await textIs(first.page, "server-state", "Your first offline note · revision 1");
  await textIs(first.page, "offline-status", "Ready to reopen offline");
  await first.page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await press(first.page, "disconnect");
  assert.equal(await transportProbe(first.page, running.url), 200);
  await first.application.context().setOffline(true);
  await first.page.waitForFunction(() => !navigator.onLine);
  assert.equal(await transportProbe(first.page, running.url), "unreachable",
    "The native renderer cannot reach an uncached asset while the owner is still running");
  const live = await fetch(new URL("/reference-build.json", running.url), { cache: "no-store", signal: AbortSignal.timeout(5_000) });
  assert.equal(live.status, 200);
  await live.body?.cancel();
  const original = "Electron queued " + randomUUID();
  const newer = "Electron retained " + randomUUID();
  await first.page.getByLabel("Title", { exact: true }).fill(original);
  await press(first.page, "save-draft");
  await press(first.page, "send-draft");
  await textIs(first.page, "submission-status", "Pending or awaiting confirmation · original text: " + original);
  await first.page.getByLabel("Title", { exact: true }).fill(newer);
  await press(first.page, "save-draft");
  await textIs(first.page, "saved-draft", newer + " · draft 2");
  const before = await ownerSnapshot(config, running.noteId);
  assert.deepEqual(before.note, [{ title: "Your first offline note", revision: 1 }]);
  assert.equal(before.receipts.length, 0);
  const bindingFile = join(profile, "sync-desktop-origin");
  const binding = await readFile(bindingFile, "utf8");
  assert.equal(binding, new URL(running.url).origin + "\n");
  await refusedDesktop(executable, running.url, profile, "Desktop profile is already open");
  assert.equal(await readFile(bindingFile, "utf8"), binding);
  await textIs(first.page, "saved-draft", newer + " · draft 2");
  await textIs(first.page, "submission-status", "Pending or awaiting confirmation · original text: " + original);
  await closeDesktop(first.application);
  desktop = undefined;

  // A cold restart must not depend on a browser online-state flag or an
  // emulation API: the actual scoped HTTP owner and replication are down.
  await backend.close();
  backend = undefined;
  await topology.stopServices();
  await assert.rejects(fetch(new URL("/reference-build.json", running.url), { signal: AbortSignal.timeout(5_000) }));
  const otherOrigin = new URL(running.url);
  otherOrigin.port = otherOrigin.port === "9" ? "10" : "9";
  await refusedDesktop(executable, otherOrigin.href, profile, "Desktop profile belongs to a different origin");
  assert.equal(await readFile(bindingFile, "utf8"), binding);

  const second = await openDesktop(executable, running.url, profile, true);
  desktop = second.application;
  second.page.on("pageerror", (error) => { pageErrors.push(error.message); });
  await second.application.context().setOffline(true);
  await second.page.waitForFunction(() => !navigator.onLine);
  await second.page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  assert.equal(await transportProbe(second.page, running.url), "unreachable");
  await textIs(second.page, "saved-draft", newer + " · draft 2");
  await textIs(second.page, "submission-status", "Pending or awaiting confirmation · original text: " + original);
  await topology.startServices();
  backend = await topology.startOwner();
  const resumed = backend;
  assert.equal(resumed.url, running.url);
  assert.equal(resumed.noteId, running.noteId);
  assert.notEqual(resumed.session, running.session);
  assert.deepEqual(await ownerSnapshot(config, running.noteId), before);
  assert.equal(await transportProbe(second.page, resumed.url), "unreachable",
    "Restarted owner must still be unreachable from the offline renderer");
  const commands: string[] = [];
  second.application.context().on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/rename") {
      const body = request.postData();
      if (body !== null) { commands.push(body); }
    }
  });
  await second.application.evaluate(({ session }) => { session.fromPartition("persist:sync-notes").disableNetworkEmulation(); });
  await second.application.context().setOffline(false);
  await second.page.waitForFunction(() => navigator.onLine);
  assert.equal(await transportProbe(second.page, resumed.url), 200);
  await second.page.getByLabel("Test session").fill(resumed.session);
  await press(second.page, "connect");
  await textIs(second.page, "server-state", original + " · revision 2");
  await textIs(second.page, "submission-status", "Accepted and observed · original text: " + original);
  await textIs(second.page, "saved-draft", newer + " · draft 2");
  const after = await ownerSnapshot(config, running.noteId);
  assert.deepEqual(after.note, [{ title: original, revision: 2 }]);
  assert.equal(after.receipts.length, 1);
  assert.ok(commands.length >= 1);
  assert.equal(new Set(commands).size, 1);
  const command = commands[0];
  assert.ok(command !== undefined);
  assert.equal(after.receipts[0]?.status, "committed");
  assert.equal(record(JSON.parse(command)).requestId, after.receipts[0].request_id);
  await closeDesktop(second.application);
  desktop = undefined;
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(await readFile(join(directory, "pnpm-lock.yaml")), frozenLock);
  await flowEvidence(t, "packaged-electron-notes", {
    electronVersion: "44.10.1", platform: process.platform, arch: process.arch,
    packaged: true, sandboxed: true, coldOfflineReopen: true, newerDraftPreserved: true,
    ownerEffects: 1, ownerReceipts: 1, originalBytesStable: true, twoCleanNativeExits: true,
    actualOwnerAndReplicationStoppedDuringReopen: true, uncachedTransportProbed: true,
    concurrentProfileRefused: true, otherOriginRefused: true, originalReceiptBound: true, commandSha256: digest(command),
    nativeServiceTopology: process.env.SYNC_NATIVE_SERVICE_ROOT !== undefined,
    rendererSandboxWitness: second.witness, osSandboxInspected: true,
    sdkArchiveSha256: digest(await readFile(join(directory, "artifacts/sync-foundation.tgz"))),
    productionDistribution: false,
  });
});
