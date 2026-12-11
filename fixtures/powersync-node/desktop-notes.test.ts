import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { test } from "node:test";
import { _electron as electron } from "playwright";
import type { ElectronApplication } from "playwright";
import { press } from "./browser-recovery.test-support.ts";
import { readReferenceAppConfig } from "./reference-app.config.ts";
import { normal, launch, ready, stop, ownerSnapshot, textIs } from "./standalone-browser.test-support.ts";
import { flowEvidence } from "./replication.test-support.ts";

async function openDesktop(executablePath: string, origin: string, profile: string, offline: boolean) {
  const application = await electron.launch({
    executablePath, args: [], chromiumSandbox: true,
    env: { ...process.env, SYNC_DESKTOP_ORIGIN: origin, SYNC_DESKTOP_PROFILE: profile,
      SYNC_DESKTOP_OFFLINE: offline ? "1" : "0" },
    timeout: 60_000,
  });
  try {
    const page = await application.firstWindow();
    await textIs(page, "app-version", "v2");
    const witness = await application.evaluate(({ app, BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (window === undefined) { throw new Error("Missing packaged renderer"); }
      return { packaged: app.isPackaged, appPath: app.getAppPath(), version: process.versions.electron,
        rendererPid: window.webContents.getOSProcessId(), noSandbox: app.commandLine.hasSwitch("no-sandbox") };
    });
    assert.equal(witness.packaged, true, "Use the assembled native application, not Electron development launch");
    assert.equal(witness.version, "44.10.1");
    assert.match(witness.appPath.replaceAll("\\", "/"), /\/resources\/app$/u);
    assert.equal(witness.noSandbox, false);
    assert.ok(Number.isSafeInteger(witness.rendererPid) && witness.rendererPid > 1);
    // Actual Linux renderer, not merely configured BrowserWindow preferences.
    const nativeStatus = await readFile("/proc/" + String(witness.rendererPid) + "/status", "utf8");
    assert.match(nativeStatus, /^NoNewPrivs:\s*1$/mu);
    assert.match(nativeStatus, /^Seccomp:\s*2$/mu);
    assert.equal(await page.evaluate(() => "syncFixture" in globalThis || "require" in globalThis || "process" in globalThis), false);
    return { application, page };
  } catch (failure) { await application.close(); throw failure; }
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
  let backend: ReturnType<typeof launch> | undefined;
  let ownsServices = false;
  t.after(async () => {
    try { if (desktop !== undefined) { await desktop.close(); } }
    finally {
      try { if (backend !== undefined) { await stop(directory, backend); } }
      finally {
        try { if (ownsServices) { await normal(directory, "services:down"); } }
        finally { await rm(root, { recursive: true, force: true }); }
      }
    }
  });
  const frozenLock = await readFile(join(directory, "pnpm-lock.yaml"));
  await normal(directory, "init");
  const config = await readReferenceAppConfig(directory);
  await normal(directory, "build");
  ownsServices = true;
  await normal(directory, "services:up");
  backend = launch(directory);
  const running = await ready(directory, backend);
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
  await first.application.evaluate(({ session }) => { session.fromPartition("persist:sync-notes").enableNetworkEmulation({ offline: true }); });
  await first.page.waitForFunction(() => !navigator.onLine);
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
  await closeDesktop(first.application);
  desktop = undefined;

  const second = await openDesktop(executable, running.url, profile, true);
  desktop = second.application;
  second.page.on("pageerror", (error) => { pageErrors.push(error.message); });
  await second.page.waitForFunction(() => !navigator.onLine);
  await textIs(second.page, "saved-draft", newer + " · draft 2");
  await textIs(second.page, "submission-status", "Pending or awaiting confirmation · original text: " + original);
  assert.deepEqual(await ownerSnapshot(config, running.noteId), before);
  const commands: string[] = [];
  second.application.context().on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/rename") {
      const body = request.postData();
      if (body !== null) { commands.push(body); }
    }
  });
  await second.application.evaluate(({ session }) => { session.fromPartition("persist:sync-notes").disableNetworkEmulation(); });
  await second.page.waitForFunction(() => navigator.onLine);
  await second.page.getByLabel("Test session").fill(running.session);
  await press(second.page, "connect");
  await textIs(second.page, "server-state", original + " · revision 2");
  await textIs(second.page, "submission-status", "Accepted and observed · original text: " + original);
  await textIs(second.page, "saved-draft", newer + " · draft 2");
  const after = await ownerSnapshot(config, running.noteId);
  assert.deepEqual(after.note, [{ title: original, revision: 2 }]);
  assert.equal(after.receipts.length, 1);
  assert.ok(commands.length >= 1);
  assert.equal(new Set(commands).size, 1);
  await closeDesktop(second.application);
  desktop = undefined;
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(await readFile(join(directory, "pnpm-lock.yaml")), frozenLock);
  await flowEvidence(t, "packaged-electron-notes", {
    electronVersion: "44.10.1", platform: process.platform, arch: process.arch,
    packaged: true, sandboxed: true, coldOfflineReopen: true, newerDraftPreserved: true,
    ownerEffects: 1, ownerReceipts: 1, originalBytesStable: true, twoCleanNativeExits: true,
    productionDistribution: false,
  });
});
