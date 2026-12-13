import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import type { BrowserContext } from "playwright";
import { press } from "./browser-recovery.test-support.ts";
import { readReferenceAppConfig, referenceComposeArgs } from "./reference-app.config.ts";
import type { ReferenceAppConfig } from "./reference-app.config.ts";
import { digest, record, normal, launch, ready, stop, docker, ownerSnapshot, textIs, openPage, processes } from "./standalone-browser.test-support.ts";
import type { RunningApp } from "./standalone-browser.test-support.ts";
import { standaloneRestoreJourney } from "./standalone-restore.test-support.ts";

async function mismatchRefused(directory: string, original: Uint8Array) {
  const path = join(directory, ".local/reference-app.json");
  const config = record(JSON.parse(Buffer.from(original).toString("utf8")));
  let failed: { readonly error: unknown } | undefined;
  try {
    await writeFile(path, JSON.stringify({ ...config, targetId: "reference-" + randomUUID() }) + "\n");
    const result = await processes.run({ command: process.execPath, args: ["reference-app.cli.ts", "start"],
      cwd: directory, timeoutMs: 30_000, strictUtf8: true });
    assert.notEqual(result.exitCode, 0);
    assert.equal(result.signal, null);
    assert.equal(result.stderr.includes("Build the ordinary full-stream app for this exact Target"), true);
    await assert.rejects(readFile(join(directory, ".local/run.json")), { code: "ENOENT" });
    // Matching frontend bytes do not grant ownership of an existing PG volume.
    await normal(directory, "build");
    const rebound = await processes.run({ command: process.execPath, args: ["reference-app.cli.ts", "start"],
      cwd: directory, timeoutMs: 30_000, strictUtf8: true });
    assert.notEqual(rebound.exitCode, 0);
    assert.equal(rebound.signal, null);
    assert.equal(rebound.stderr.includes("Reference database belongs to another Target"), true);
    await assert.rejects(readFile(join(directory, ".local/run.json")), { code: "ENOENT" });
  } catch (error) { failed = { error }; }
  try {
    await writeFile(path, original);
    await normal(directory, "build");
  } catch (cleanupFailure) {
    throw new AggregateError([...(failed === undefined ? [] : [failed.error]), cleanupFailure],
      "Reference configuration/build restoration failed", { cause: cleanupFailure });
  }
  if (failed !== undefined) { throw failed.error; }
}

async function sharedJourney(directory: string, config: ReferenceAppConfig, profile: string, originalTitle: string, errors: string[]) {
  await normal(directory, "build", ["--multi-tab"]);
  const wrong = await processes.run({ command: process.execPath, args: ["reference-app.cli.ts", "start"],
    cwd: directory, timeoutMs: 30_000, strictUtf8: true });
  assert.notEqual(wrong.exitCode, 0);
  assert.match(wrong.stderr, /exact Target and profile/u);
  await assert.rejects(readFile(join(directory, ".local/run.json")), { code: "ENOENT" });
  const app = launch(directory, ["--multi-tab"]);
  let context: BrowserContext | undefined;
  try {
    const running = await ready(directory, app);
    const commands: string[] = [];
    context = await chromium.launchPersistentContext(join(profile, "shared"), { headless: true });
    const first = await openPage(context, running.url, errors, commands);
    await first.getByLabel("Test session").fill(running.session);
    await press(first, "open-account");
    await press(first, "connect");
    await first.getByLabel("Note ID").fill(running.noteId);
    await press(first, "select-note");
    await textIs(first, "server-state", originalTitle + " · revision 2");
    await textIs(first, "offline-status", "Ready to reopen offline");
    await first.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const second = await context.newPage();
    second.on("pageerror", (failure) => { errors.push(failure.message); });
    await second.goto(running.url);
    await textIs(second, "server-state", originalTitle + " · revision 2");
    assert.equal(await second.evaluate(() => "syncFixture" in globalThis), false);
    await second.getByLabel("Test session").fill(running.session);
    await press(second, "connect");
    await press(first, "disconnect");
    await context.setOffline(true);
    const title = "Shared standalone offline draft " + randomUUID();
    await first.getByLabel("Title", { exact: true }).fill(title);
    await press(first, "save-draft");
    await press(first, "send-draft");
    await textIs(second, "saved-draft", title + " · draft 1");
    await textIs(second, "submission-status", "Pending or awaiting confirmation · original text: " + title);
    assert.equal((await ownerSnapshot(config, running.noteId)).receipts.length, 1);
    await first.close();
    await context.close();
    context = await chromium.launchPersistentContext(join(profile, "shared"), { headless: true, offline: true });
    const reopened = await openPage(context, running.url, errors, commands);
    await textIs(reopened, "saved-draft", title + " · draft 1");
    await textIs(reopened, "submission-status", "Pending or awaiting confirmation · original text: " + title);
    await context.setOffline(false);
    await reopened.getByLabel("Test session").fill(running.session);
    await press(reopened, "connect");
    await textIs(reopened, "server-state", title + " · revision 3");
    await textIs(reopened, "submission-status", "Accepted and observed · original text: " + title);
    const accepted = await ownerSnapshot(config, running.noteId);
    assert.deepEqual(accepted.note, [{ title, revision: 3 }]);
    assert.equal(accepted.receipts.length, 2);
    assert.ok(commands.length > 0);
    assert.equal(new Set(commands).size, 1);
    return { pages: 2, profileMismatchRefused: true, coldOfflineReopen: true,
      sharedDraftAndSubmissionObserved: true, ownerEffects: 1, terminalReceipts: 1 };
  } finally {
    try { await context?.close(); }
    finally { await stop(directory, app); }
  }
}

async function assertDocumentedEntrypoints(directory: string) {
  const manifest = record(JSON.parse(await readFile(join(directory, "package.json"), "utf8")));
  const scripts = record(manifest.scripts);
  for (const [script, action] of [["setup:local", "init"], ["build", "build"], ["services:up", "services:up"],
    ["services:down", "services:down"], ["start", "start"]] as const) {
    assert.equal(scripts[script], "node reference-app.cli.ts " + action, "execute the identical documented Node entrypoint");
  }
}

await test("documented standalone app preserves offline work and server data through ordinary lifecycle", { timeout: 540_000 }, async (t) => {
  const directory = process.env.SYNC_EXAMPLE_DIRECTORY;
  assert.ok(directory !== undefined && isAbsolute(directory), "Run the outside-workspace example qualification");
  await assertDocumentedEntrypoints(directory);
  const profileRoot = await mkdtemp(join(tmpdir(), "sync-first-app-browser-"));
  const profile = join(profileRoot, "legacy");
  const apps: RunningApp[] = [];
  const pageErrors: string[] = [];
  const commands: string[] = [];
  let context: BrowserContext | undefined;
  let config: ReferenceAppConfig | undefined;
  let ownsServices = false;
  t.after(async () => {
    const failures: unknown[] = [];
    try { await context?.close(); } catch (failure) { failures.push(failure); }
    for (const app of apps.toReversed()) { try { await stop(directory, app); } catch (failure) { failures.push(failure); } }
    if (config !== undefined && ownsServices) {
      try { await normal(directory, "services:down"); } catch (failure) { failures.push(failure); }
      // Only this qualification's previously absent project/volume is destroyed.
      // The normal documented down command was separately proven to retain data.
      try { await docker(directory, config, [...referenceComposeArgs(config), "down", "--volumes"]); }
      catch (failure) { failures.push(failure); }
    }
    try { await rm(profileRoot, { recursive: true, force: true }); } catch (failure) { failures.push(failure); }
    if (failures.length > 0) { throw new AggregateError(failures, "Standalone example qualification cleanup failed"); }
  });
  const started = performance.now();
  await normal(directory, "init");
  const originalConfig = await readFile(join(directory, ".local/reference-app.json"));
  await normal(directory, "init");
  assert.equal(digest(await readFile(join(directory, ".local/reference-app.json"))), digest(originalConfig));
  config = await readReferenceAppConfig(directory);
  const setupMs = Math.round(performance.now() - started);
  const buildStarted = performance.now();
  await normal(directory, "build");
  const buildMs = Math.round(performance.now() - buildStarted);
  assert.equal((await docker(directory, config, ["volume", "ls", "--quiet", "--filter", "label=com.docker.compose.project=" + config.projectName])).trim(), "");
  assert.equal((await docker(directory, config, ["ps", "--all", "--quiet", "--filter", "label=com.docker.compose.project=" + config.projectName])).trim(), "");
  ownsServices = true;
  const servicesStarted = performance.now();
  await normal(directory, "services:up");
  const servicesStartMs = Math.round(performance.now() - servicesStarted);
  const applicationStarted = performance.now();
  const first = launch(directory); apps.push(first);
  const initial = await ready(directory, first);
  const applicationStartMs = Math.round(performance.now() - applicationStarted);
  const lease = await readFile(join(directory, ".local/run.json"));
  const secondStart = await processes.run({ command: process.execPath, args: ["reference-app.cli.ts", "start"],
    cwd: directory, timeoutMs: 30_000, strictUtf8: true });
  assert.notEqual(secondStart.exitCode, 0);
  assert.equal(secondStart.stderr.includes("An example run is already recorded"), true);
  assert.equal(digest(await readFile(join(directory, ".local/run.json"))), digest(lease));
  assert.equal(first.observation.outcome === undefined, true);

  const initialBrowserStarted = performance.now();
  context = await chromium.launchPersistentContext(profile, { headless: true });
  let page = await openPage(context, initial.url, pageErrors, commands);
  await page.getByLabel("Test session").fill(initial.session);
  await press(page, "open-account");
  await press(page, "connect");
  await page.getByLabel("Note ID").fill(initial.noteId);
  await press(page, "select-note");
  await textIs(page, "server-state", "Your first offline note · revision 1");
  await textIs(page, "offline-status", "Ready to reopen offline");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const initialBrowserReadyMs = Math.round(performance.now() - initialBrowserStarted);
  const offlineCommitStarted = performance.now();
  const title = "Saved offline through the standalone app " + randomUUID();
  await context.setOffline(true);
  await page.getByLabel("Title", { exact: true }).fill(title);
  await press(page, "save-draft");
  await press(page, "send-draft");
  await textIs(page, "saved-draft", title + " · draft 1");
  await textIs(page, "submission-status", "Pending or awaiting confirmation · original text: " + title);
  assert.deepEqual(await ownerSnapshot(config, initial.noteId), { note: [{ title: "Your first offline note", revision: 1 }], receipts: [] });
  const browser = context.browser();
  assert.ok(browser !== null);
  const chromiumVersion = browser.version();
  await context.close();
  assert.equal(browser.isConnected(), false);
  context = await chromium.launchPersistentContext(profile, { headless: true, offline: true });
  page = await openPage(context, initial.url, pageErrors, commands);
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  await textIs(page, "saved-draft", title + " · draft 1");
  await textIs(page, "submission-status", "Pending or awaiting confirmation · original text: " + title);
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), title);
  await context.setOffline(false);
  await page.getByLabel("Test session").fill(initial.session);
  await press(page, "connect");
  await textIs(page, "submission-status", "Accepted and observed · original text: " + title);
  await textIs(page, "server-state", title + " · revision 2");
  const accepted = await ownerSnapshot(config, initial.noteId);
  assert.deepEqual(accepted.note, [{ title, revision: 2 }]);
  assert.equal(accepted.receipts.length, 1);
  assert.equal(accepted.receipts[0]?.status, "committed");
  assert.ok(commands.length > 0);
  assert.equal(new Set(commands).size, 1, "every observed HTTP attempt preserves the same original command");
  const command = commands[0]; assert.ok(command !== undefined);
  assert.equal(record(JSON.parse(command)).requestId, accepted.receipts[0].request_id);
  const offlineCommitMs = Math.round(performance.now() - offlineCommitStarted);
  await context.close(); context = undefined;
  await stop(directory, first, initial.url);
  await mismatchRefused(directory, originalConfig);
  assert.deepEqual(await ownerSnapshot(config, initial.noteId), accepted, "a rejected Target cannot change the retained edit or receipt");
  await normal(directory, "services:down");
  assert.notEqual((await docker(directory, config, ["volume", "ls", "--quiet", "--filter", "label=com.docker.compose.project=" + config.projectName])).trim(), "");
  await normal(directory, "services:up");
  const restarted = launch(directory); apps.push(restarted);
  const current = await ready(directory, restarted);
  assert.equal(current.session !== initial.session, true, "normal restart rotates ephemeral sessions");
  assert.equal(current.url, initial.url);
  assert.equal(current.noteId, initial.noteId);
  assert.deepEqual(await ownerSnapshot(config, current.noteId), accepted, "normal stop/up and idempotent seed preserve the actual edit and receipt");
  context = await chromium.launchPersistentContext(profile, { headless: true });
  page = await openPage(context, current.url, pageErrors, commands);
  await page.getByLabel("Test session").fill(current.session);
  await press(page, "connect");
  await textIs(page, "server-state", title + " · revision 2");
  // This workspace is now synchronized. Release the ordinary native database
  // owner before switching browser profiles; the earlier pending-work cold
  // restart deliberately exercises process exit without this explicit close.
  await press(page, "close");
  await textIs(page, "connection-status", "No workspace is open.");
  await context.close(); context = undefined;
  await stop(directory, restarted, current.url);
  const shared = await sharedJourney(directory, config, profileRoot, title, pageErrors);
  const restore = await standaloneRestoreJourney({ directory, config, profile, receiptProfile: join(profileRoot, "restore-receipt"), errors: pageErrors });
  await normal(directory, "services:down");
  assert.equal((await docker(directory, config, ["ps", "--all", "--quiet", "--filter", "label=com.docker.compose.project=" + config.projectName])).trim(), "");
  assert.deepEqual(pageErrors, []);
  const evidence = {
    qualification: "standalone-browser-first-app", sourceRevision: process.env.SYNC_QUALIFICATION_SOURCE_SHA ?? null,
    nodeVersion: process.versions.node, chromiumVersion, setupMs, buildMs, servicesStartMs,
    applicationStartMs, initialBrowserReadyMs, offlineCommitMs,
    totalMs: Math.round(performance.now() - started), measurements: "automated normal CLI and UI; installed toolchain/cache; not human onboarding",
    entrypointSha256: digest(await readFile(join(directory, "reference-app.cli.ts"))),
    setupPreservedConfiguration: true, secondStartRefused: true, mismatchedBuildTargetRefused: true,
    existingDatabaseTargetMismatchRefused: true,
    privateBrowserDiagnostics: false, coldOfflineProcessRestarts: 1, commandSha256: digest(command),
    sharedBrowser: shared, restoredOwner: restore,
    ownerEffects: 1, terminalReceipts: 1, servicesRestartPreservedData: true, seedPreservedEdits: true,
    foregroundStops: apps.length, stopOutcome: "cancelled; observed native exit 0; cleanup marker; removed readiness; closed HTTP port",
    ordinaryServiceStopRemovedVolumes: false, ordinaryServiceStopRemovedContainers: true,
    publicationQualified: false,
  };
  const output = process.env.SYNC_QUALIFICATION_OUTPUT;
  if (output !== undefined) {
    assert.ok(isAbsolute(output)); await mkdir(output, { recursive: true });
    await writeFile(join(output, "standalone-browser.json"), JSON.stringify(evidence, null, 2) + "\n");
  }
  t.diagnostic(JSON.stringify(evidence));
});
