import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { chromium } from "playwright";
import type { BrowserContext, Page } from "playwright";
import { press } from "./browser-recovery.test-support.ts";
import { dumpPgArchive, restorePgArchive } from "./pg-restore.test-support.ts";
import { referenceComposeArgs } from "./reference-app.config.ts";
import type { ReferenceAppConfig } from "./reference-app.config.ts";
import { docker, launch, normal, openPage, ownerSnapshot, ready, record, stop, textIs } from "./standalone-browser.test-support.ts";
import type { ReadyApp } from "./standalone-browser.test-support.ts";

interface Scenario {
  readonly directory: string;
  readonly config: ReferenceAppConfig;
  readonly profile: string;
  readonly receiptProfile: string;
  readonly errors: string[];
}

interface RetainedEditor {
  readonly profile: string;
  readonly pendingTitle: string;
  readonly draftTitle: string;
  readonly draftText: string;
}

async function onlineEditor(scenario: Scenario, context: BrowserContext, running: ReadyApp, row: { title: string; revision: number }, fresh: boolean) {
  const page = await openPage(context, running.url, scenario.errors, []);
  await page.getByLabel("Test session").fill(running.session);
  if (fresh) { await press(page, "open-account"); }
  try { await press(page, "connect"); }
  catch (failure) {
    // Report only ordinary UI state, not credentials or stored user data.
    const state = await page.evaluate(() => ({
      connection: document.getElementById("connection-status")?.textContent,
      offline: document.getElementById("offline-status")?.textContent,
      message: document.getElementById("message")?.textContent,
      busy: document.body.getAttribute("aria-busy"),
      controlled: navigator.serviceWorker.controller !== null,
    }));
    throw new Error("Standalone restore editor did not become ready: " + JSON.stringify(state), { cause: failure });
  }
  await page.getByLabel("Note ID").fill(running.noteId);
  await press(page, "select-note");
  await textIs(page, "server-state", row.title + " · revision " + String(row.revision));
  await textIs(page, "offline-status", "Ready to reopen offline");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  return page;
}

async function queueEditor(context: BrowserContext, page: Page, profile: string): Promise<RetainedEditor> {
  await press(page, "disconnect");
  await context.setOffline(true);
  const pendingTitle = "Restore original " + randomUUID();
  const draftTitle = "Newer retained draft " + randomUUID();
  await page.getByLabel("Title", { exact: true }).fill(pendingTitle);
  await press(page, "save-draft");
  await press(page, "send-draft");
  await textIs(page, "submission-status", "Pending or awaiting confirmation · original text: " + pendingTitle);
  await page.getByLabel("Title", { exact: true }).fill(draftTitle);
  await press(page, "save-draft");
  const draftText = await page.locator("#saved-draft").innerText();
  assert.ok(draftText.startsWith(draftTitle + " · draft "));
  return { profile, pendingTitle, draftTitle, draftText };
}

async function commitWithoutAck(context: BrowserContext, page: Page, session: string, original: RetainedEditor) {
  const witnessed = Promise.withResolvers<string>();
  await context.route("**/rename", async (route) => {
    try {
      const body = record(JSON.parse(route.request().postData() ?? ""));
      assert.equal(body.title, original.pendingTitle);
      assert.equal(typeof body.requestId, "string");
      const response = await route.fetch({ maxRetries: 0 });
      assert.equal(response.status(), 200);
      assert.equal(await response.json(), "committed");
      await route.abort("failed");
      await context.setOffline(true);
      witnessed.resolve(String(body.requestId));
    } catch (error) {
      witnessed.reject(error);
      await route.abort("failed").catch(() => {});
    }
  }, { times: 1 });
  await context.setOffline(false);
  await page.getByLabel("Test session").fill(session);
  await press(page, "connect");
  const id = await witnessed.promise;
  await textIs(page, "submission-status", "Pending or awaiting confirmation · original text: " + original.pendingTitle);
  await textIs(page, "saved-draft", original.draftText);
  return id;
}

async function stageEditors(scenario: Scenario, running: ReadyApp) {
  const before = await ownerSnapshot(scenario.config, running.noteId);
  const row = before.note[0];
  assert.ok(row !== undefined);
  const unknownProfile = scenario.profile;
  const knownProfile = scenario.receiptProfile;
  let unknown: RetainedEditor;
  let known: RetainedEditor;
  let knownId: string;
  const first = await chromium.launchPersistentContext(unknownProfile, { headless: true });
  try {
    const page = await onlineEditor(scenario, first, running, row, false);
    unknown = await queueEditor(first, page, unknownProfile);
    assert.deepEqual(await ownerSnapshot(scenario.config, running.noteId), before);
  } finally { await first.close(); }
  const second = await chromium.launchPersistentContext(knownProfile, { headless: true });
  try {
    const page = await onlineEditor(scenario, second, running, row, true);
    known = await queueEditor(second, page, knownProfile);
    knownId = await commitWithoutAck(second, page, running.session, known);
  } finally { await second.close(); }
  const committed = await ownerSnapshot(scenario.config, running.noteId);
  assert.deepEqual(committed.note, [{ title: known.pendingTitle, revision: row.revision + 1 }]);
  assert.equal(committed.receipts.length, before.receipts.length + 1);
  assert.ok(committed.receipts.some((r) => r.request_id === knownId && r.status === "committed"));
  return { unknown, known, knownId, committed };
}

async function updateRecoveryShell(page: Page) {
  if (!(await page.locator("#recovery-status").isVisible())) {
    await press(page, "check-update");
    await textIs(page, "update-status", "An update is ready. Saved drafts and pending work will stay on this device.");
    await Promise.all([page.waitForEvent("load"), page.locator("#apply-update").click()]);
  }
  await page.locator("#recovery-status").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.getElementById("server-state")?.textContent.startsWith("Cached; continuity unconfirmed · ") === true);
}

async function reconcileEditor(scenario: Scenario, running: ReadyApp, editor: RetainedEditor, known: boolean) {
  // The previous app is cached under its original Service Worker. Prove
  // the retained editor cold/offline before exposing it to a different
  // deployed recovery-only asset graph. This avoids mixing network-served
  // recovery HTML with the older worker/asset set during navigation.
  let context = await chromium.launchPersistentContext(editor.profile, { headless: true, offline: true });
  const sent: string[] = [];
  const watch = (value: BrowserContext) => {
    value.on("request", (request) => {
      const url = new URL(request.url());
      if (request.method() === "POST" && url.pathname === "/rename") { sent.push("rename"); }
      if (url.port === String(scenario.config.powersyncPort)) { sent.push("replication"); }
    });
  };
  watch(context);
  try {
    const page = await openPage(context, running.url, scenario.errors, []);
    await textIs(page, "saved-draft", editor.draftText);
    await textIs(page, "offline-status", "Ready to reopen offline");
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null && !navigator.onLine);
    assert.deepEqual(sent, [], "cold original editor must not consult the restored owner");
    await context.setOffline(false);
    await page.waitForFunction(() => navigator.onLine);
    await updateRecoveryShell(page);
    await textIs(page, "saved-draft", editor.draftText);
    await textIs(page, "submission-status", "Pending or awaiting confirmation · original text: " + editor.pendingTitle);
    await page.getByLabel("Test session").fill(running.session);
    await press(page, "connect");
    assert.equal(await page.locator("#send-draft").isDisabled(), true);
    await page.locator("#check-original").waitFor({ state: "visible" });
    await press(page, "check-original");
    if (known) {
      await textIs(page, "original-outcome", "Original result found: committed. Checking did not complete the queue.");
      await page.locator("#resume-original").waitFor({ state: "visible" });
      await press(page, "resume-original");
      await textIs(page, "submission-status", "Accepted; current projection not confirmed · original text: " + editor.pendingTitle);
      await page.locator("#resume-original").waitFor({ state: "hidden" });
    } else {
      await textIs(page, "original-outcome", "Owner continuity is unconfirmed. Keep your draft or export it; sending is paused.");
      await textIs(page, "submission-status", "Pending or awaiting confirmation · original text: " + editor.pendingTitle);
      assert.equal(await page.locator("#resume-original").isHidden(), true);
    }
    await press(page, "export-draft");
    assert.match(await page.locator("#export-result").innerText(), new RegExp(editor.draftTitle, "u"));
    await context.close();
    context = await chromium.launchPersistentContext(editor.profile, { headless: true, offline: true });
    watch(context);
    const reopened = await openPage(context, running.url, scenario.errors, []);
    await textIs(reopened, "saved-draft", editor.draftText);
    await textIs(reopened, "submission-status", (known ? "Accepted; current projection not confirmed" : "Pending or awaiting confirmation") +
      " · original text: " + editor.pendingTitle);
    assert.equal(await reopened.locator("#send-draft").isDisabled(), true);
    assert.deepEqual(sent, [], "restore recovery makes no mutation or original replication request");
  } finally { await context.close(); }
}

export async function standaloneRestoreJourney(scenario: Scenario) {
  const { directory, config } = scenario;
  await normal(directory, "build");
  const original = launch(directory);
  const running = await ready(directory, original);
  let staged: Awaited<ReturnType<typeof stageEditors>>;
  try { staged = await stageEditors(scenario, running); }
  finally { await stop(directory, original, running.url); }

  const scopedDocker = (args: readonly string[]) => docker(directory, config, [...referenceComposeArgs(config), ...args.slice(1)]);
  // Pause the old replication service; the independently restored owner must
  // never imply that this service's old projection cursor is valid.
  await normal(directory, "services:up", ["--recovery-only"]);
  assert.equal((await scopedDocker(["compose", "ps", "--status", "running", "--quiet", "powersync"])).trim(), "");
  const name = "reference_restore_" + randomUUID().replaceAll("-", "");
  assert.match(name, /^reference_restore_[0-9a-f]{32}$/u);
  const admin = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:" + String(config.postgresPort) + "/fixture" });
  let created = false;
  try {
    const snapshot = await dumpPgArchive("fixture", false, scopedDocker);
    await admin.query('CREATE DATABASE "' + name + '" TEMPLATE template0');
    created = true;
    await restorePgArchive(name, snapshot, scopedDocker);
    assert.deepEqual(await ownerSnapshot(config, running.noteId, name), staged.committed);

    await normal(directory, "build", ["--recovery-only"]);
    const held = launch(directory, ["--recovery-only", "--restored-database", name]);
    try {
      const recovery = await ready(directory, held);
      assert.equal(recovery.url, running.url);
      await reconcileEditor(scenario, recovery, staged.unknown, false);
      await reconcileEditor(scenario, recovery, staged.known, true);
      assert.deepEqual(await ownerSnapshot(config, running.noteId, name), staged.committed);
      assert.deepEqual(await ownerSnapshot(config, running.noteId), staged.committed);
    } finally { await stop(directory, held); }
    const copy = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:" + String(config.postgresPort) + "/" + name });
    try {
      assert.equal((await copy.query<{ restore_hold: boolean }>("SELECT restore_hold FROM sync_reference_identity WHERE id = 1")).rows[0]?.restore_hold, true);
    } finally { await copy.end(); }
    return { actualPgDumpRestore: true, ordinaryCliAndUi: true, unknownOriginalHeld: true,
      matchingReceiptOnlyCompleted: true, newerDraftsPreserved: true, coldReopen: true,
      restoredOwnerEffects: 0, restoredOwnerReceiptCount: staged.committed.receipts.length,
      restoredReplicationStarted: false, sourceDatabaseUnchanged: true, durableRestoreHold: true };
  } finally {
    try { if (created) { await admin.query('DROP DATABASE "' + name + '" WITH (FORCE)'); } }
    finally { await admin.end(); }
  }
}
