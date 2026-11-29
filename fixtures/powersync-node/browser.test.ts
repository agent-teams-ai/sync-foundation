import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eventually } from "./replication.test-support.ts";
import { flowEvidence } from "./reference-flows.test-support.ts";
import { clearDisposableOrigin, originQuotaJourney } from "./browser-storage.test-support.ts";
import { test } from "node:test";
import { Pool } from "pg";
import { chromium } from "playwright";
import { startAuthority } from "./authority.ts";
import { buildBrowserReference, serveBrowserReference } from "./browser-build.ts";
import type { BrowserContext, Page } from "playwright";
import { closeRecoveryJourney, exported, press, queueBytes } from "./browser-recovery.test-support.ts";
import type { BrowserGlobal, QueuedCommand } from "./browser-recovery.test-support.ts";
import { browserRetentionJourney } from "./browser-retention.test-support.ts";

interface BrowserResources {
  readonly cleanup: (() => Promise<void>)[];
  readonly pageErrors: string[];
}

interface BrowserScenario extends BrowserResources {
  readonly pool: Pool;
  readonly authority: Awaited<ReturnType<typeof startAuthority>>;
  readonly directory: string;
  readonly profile: string;
  readonly served: string;
  readonly v2: string;
  readonly url: string;
  readonly noteId: string;
  readonly hiddenId: string;
  readonly output: string | undefined;
  readonly completed: string[];
  owner: BrowserContext;
  page: Page;
  ownerSession: string;
  restarts: number;
}

async function launch(resources: BrowserResources, profile: string, offline: boolean) {
  const context = await chromium.launchPersistentContext(profile, { headless: true, offline });
  resources.cleanup.push(() => context.close());
  return context;
}

async function ready(page: Page) {
  await page.waitForFunction(() => "syncFixture" in globalThis);
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.ready);
}

async function openPage(context: BrowserContext, resources: BrowserResources, url: string) {
  const page = context.pages()[0] ?? await context.newPage();
  page.on("pageerror", (failure) => { resources.pageErrors.push(failure.message); });
  await page.goto(url);
  await ready(page);
  return page;
}

async function view(page: Page, noteId: string) {
  const result = await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().read(id), noteId);
  assert.equal(result.kind, "available");
  return result.value;
}

async function saveTitle(page: Page, title: string) {
  await page.getByLabel("Title", { exact: true }).fill(title);
  await press(page, "save-draft");
  assert.ok((await page.locator("#saved-draft").innerText()).startsWith(title + " · draft "));
}

async function waitProjection(page: Page, noteId: string, revision: number) {
  await eventually(async () => page.evaluate(async (expected) =>
    (await (globalThis as BrowserGlobal).syncFixture.notes()).some((row) =>
      row.id === expected.noteId && row.revision === expected.revision), { noteId, revision }), "observed note revision");
}

async function waitReceipt(page: Page, requestId: string, status: string) {
  await eventually(async () => page.evaluate(async (expected) =>
    (await (globalThis as BrowserGlobal).syncFixture.receipts()).some((row) =>
      row.id === expected.requestId && row.status === expected.status), { requestId, status }), "native terminal receipt");
}

async function drained(page: Page) {
  await eventually(async () => page.evaluate(async () =>
    !(await (globalThis as BrowserGlobal).syncFixture.pending())), "native upload queue completion");
}

async function restartOffline(scenario: BrowserScenario) {
  const process = scenario.owner.browser();
  assert.ok(process !== null);
  // Closing the persistent context terminates its whole Chromium process.
  // No feature close, storage export/import, or online warmup is performed.
  await scenario.owner.close();
  assert.equal(process.isConnected(), false);
  scenario.owner = await launch(scenario, scenario.profile, true);
  scenario.restarts++;
  scenario.page = await openPage(scenario.owner, scenario, scenario.url);
  assert.equal(await scenario.page.evaluate(() => navigator.onLine), false);
}

async function coldOfflineJourney(scenario: BrowserScenario): Promise<QueuedCommand> {
  let page = scenario.page;
  await page.getByLabel("Test session").fill(scenario.ownerSession);
  await press(page, "open-account");
  await press(page, "connect");
  await waitProjection(page, scenario.noteId, 1);
  assert.ok(!(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes()))
    .some((note) => note.id === scenario.hiddenId));
  await page.getByLabel("Note ID").fill(scenario.noteId);
  await press(page, "select-note");
  await page.waitForFunction(() => (globalThis as BrowserGlobal).syncFixture.state().assetsReady &&
    navigator.serviceWorker.controller !== null);
  await scenario.owner.setOffline(true);
  await saveTitle(page, "offline first draft");
  await press(page, "send-draft");
  const submitted = (await view(page, scenario.noteId)).submission;
  assert.ok(submitted !== null);
  assert.equal(submitted.state, "pending-or-unknown");
  await saveTitle(page, "newer offline draft");
  const original = { requestId: submitted.requestId, bytes: await queueBytes(page) };
  assert.equal(scenario.authority.attempts.has(original.requestId), false);
  await restartOffline(scenario);
  page = scenario.page;
  assert.equal((await view(page, scenario.noteId)).draft?.title, "newer offline draft");
  assert.equal(await queueBytes(page), original.bytes);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().hasSession), false);
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), "newer offline draft");
  await saveTitle(page, "draft after cold restart");
  const repeated = await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client()
    .submitDraft({ noteId: id, draftRevision: 1 }), scenario.noteId);
  assert.deepEqual(repeated, { kind: "admitted", requestId: original.requestId, repeated: true });
  assert.equal(await queueBytes(page), original.bytes);
  scenario.completed.push("offline app, worker and WASM after full Chromium restart");
  return original;
}

async function updateJourney(scenario: BrowserScenario, original: QueuedCommand) {
  let page = scenario.page;
  // Reconnect only the browser network to fetch assets. The reopened Host has
  // no bearer and does not connect PowerSync or wait for a remote queue drain.
  await scenario.owner.setOffline(false);
  await cp(scenario.v2, scenario.served, { recursive: true });
  await press(page, "check-update");
  await page.waitForFunction(() => (globalThis as BrowserGlobal).syncFixture.state().updateAvailable);
  await page.getByLabel("Title", { exact: true }).fill("saved before version update");
  assert.equal(scenario.authority.attempts.has(original.requestId), false);
  await Promise.all([
    page.waitForEvent("load"),
    page.locator("#apply-update").click(),
  ]);
  await ready(page);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().version), 2);
  assert.equal(await queueBytes(page), original.bytes);
  assert.equal((await view(page, scenario.noteId)).draft?.title, "saved before version update");
  assert.equal(scenario.authority.attempts.has(original.requestId), false);
  await restartOffline(scenario);
  page = scenario.page;
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().version), 2);
  const retained: unknown = JSON.parse(await exported(page, scenario.noteId));
  assert.deepEqual(retained, {
    format: "notes-draft-v1", sourceFormatVersion: 1, complete: true,
    noteId: scenario.noteId, title: "saved before version update",
    draftRevision: 4, baseRevision: 1, annotation: null,
  });

  assert.equal(await queueBytes(page), original.bytes);
  if (scenario.output !== undefined) {
    await mkdir(scenario.output, { recursive: true });
    await page.screenshot({ path: join(scenario.output, "browser-offline-v2.png"), fullPage: true });
  }
  scenario.completed.push("prompted v1 to v2 additive schema update with pending command and cold offline reopen");
}

async function recoveryJourney(scenario: BrowserScenario, original: QueuedCommand) {
  const page = scenario.page;
  const before = await exported(page, scenario.noteId);
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.setStorageReadOnly(true));
  await page.getByLabel("Title", { exact: true }).fill("recoverable unsaved text");
  await press(page, "save-draft");
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), "recoverable unsaved text");
  assert.ok((await page.locator("#message").innerText()).includes("has not been saved"));
  assert.equal(await exported(page, scenario.noteId), before, "real rejected SQLite write retained the previous draft");
  await press(page, "export-draft");
  assert.equal(await page.locator("#export-result").innerText(), before);
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.setStorageReadOnly(false));
  await press(page, "save-draft");
  const repaired = await view(page, scenario.noteId);
  assert.equal(repaired.draft?.title, "recoverable unsaved text");
  assert.equal(repaired.draft.revision, 5);
  const upgraded: unknown = JSON.parse(await exported(page, scenario.noteId));
  assert.deepEqual(upgraded, {
    format: "notes-draft-v1", sourceFormatVersion: 2, complete: true,
    noteId: scenario.noteId, title: "recoverable unsaved text",
    draftRevision: 5, baseRevision: 1, annotation: null,
  });
  // Another editor uses the same feature contract, without a second writer DB.
  // Its save makes the visible editor's captured revision stale.
  await page.getByLabel("Title", { exact: true }).fill("my unsaved edit");
  const otherSave = await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client()
    .saveDraft({ noteId: id, title: "saved by another editor", expectedDraftRevision: 5 }), scenario.noteId);
  assert.deepEqual(otherSave, { kind: "saved", revision: 6 });
  await press(page, "save-draft");
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), "my unsaved edit");
  assert.equal(await page.locator("#use-saved-draft").isVisible(), true);
  assert.ok((await page.locator("#saved-draft").innerText()).includes("saved by another editor · draft 6"));
  await press(page, "use-saved-draft");
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), "saved by another editor");
  await saveTitle(page, "v2 draft after recovery");
  assert.equal((await view(page, scenario.noteId)).draft?.revision, 7);
  assert.equal(await queueBytes(page), original.bytes);
  scenario.completed.push("actual SQLite write refusal, readable draft export, stale editor recovery by explicit choice");
}

async function settlementJourney(scenario: BrowserScenario, original: QueuedCommand) {
  const page = scenario.page;
  await scenario.owner.setOffline(false);
  await page.getByLabel("Test session").fill(scenario.ownerSession);
  await press(page, "connect");
  await waitReceipt(page, original.requestId, "committed");
  await waitProjection(page, scenario.noteId, 2);
  await drained(page);
  assert.ok((scenario.authority.attempts.get(original.requestId) ?? 0) >= 2, "lost ACK retried original identity");
  assert.deepEqual((await scenario.pool.query("SELECT title, revision FROM notes WHERE id = $1", [scenario.noteId])).rows,
    [{ title: "offline first draft", revision: 2 }]);
  const value = await view(page, scenario.noteId);
  assert.equal(value.submission?.observation, "observed");
  assert.equal(value.draft?.title, "v2 draft after recovery");
  assert.equal(value.draft.baseRevision, 1, "newer draft is not silently rebased by the old ACK");
  assert.deepEqual(await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client()
    .submitDraft({ noteId: id, draftRevision: 1 }), scenario.noteId),
  { kind: "admitted", requestId: original.requestId, repeated: true });
  await press(page, "disconnect");
  await scenario.pool.query("UPDATE notes SET title = 'independent server edit', revision = 3 WHERE id = $1 AND revision = 2", [scenario.noteId]);
  await press(page, "send-draft");
  const conflict = (await view(page, scenario.noteId)).submission;
  assert.ok(conflict !== null);
  assert.notEqual(conflict.requestId, original.requestId);
  await press(page, "connect");
  await waitReceipt(page, conflict.requestId, "conflict");
  await waitProjection(page, scenario.noteId, 3);
  await drained(page);
  await page.locator("#resolve-conflict").waitFor({ state: "visible" });
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), "v2 draft after recovery");
  await press(page, "resolve-conflict");
  const resolved = (await view(page, scenario.noteId)).submission;
  assert.ok(resolved !== null);
  assert.notEqual(resolved.requestId, conflict.requestId);
  await waitReceipt(page, resolved.requestId, "committed");
  await waitProjection(page, scenario.noteId, 4);
  await drained(page);
  assert.deepEqual((await scenario.pool.query("SELECT title, revision FROM notes WHERE id = $1", [scenario.noteId])).rows,
    [{ title: "v2 draft after recovery", revision: 4 }]);
  scenario.completed.push("lost ACK idempotency, retained newer draft and explicit conflict resolution");
}

async function refusedOpenCannotRestoreLease(scenario: BrowserScenario) {
  const page = scenario.page;
  const before = await exported(page, scenario.noteId);
  await page.evaluate((session) => (globalThis as BrowserGlobal).syncFixture.refreshCredentials(session), scenario.ownerSession);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().accessAllowed), true);
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close());
  await scenario.owner.setOffline(true);
  const unknown = await page.evaluate(async (session) => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    try { await fixture.open("owner", session); return null; }
    catch { return fixture.state().error; }
  }, scenario.ownerSession);
  assert.equal(unknown, "browser.credentials-unavailable");
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.openCached("owner"));
  assert.equal(await exported(page, scenario.noteId), before, "network failure does not revoke a valid cached lease");
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close());
  await scenario.owner.setOffline(false);
  scenario.authority.setSessionAccess(scenario.ownerSession, { allowed: false });
  const refused = await page.evaluate(async (session) => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    try { await fixture.open("owner", session); return false; }
    catch { return fixture.state().error === "browser.access-denied" && fixture.state().account === null; }
  }, scenario.ownerSession);
  assert.equal(refused, true);
  await scenario.owner.setOffline(true);
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.openCached("owner"));
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().accessAllowed), false);
  assert.deepEqual(await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().read(id), scenario.noteId),
    { kind: "unavailable", reason: { code: "notes.access-expired" } });
  assert.deepEqual(await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().exportDraft(id), scenario.noteId),
    { kind: "refused", reason: { code: "notes.access-expired" } });
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close());
  scenario.authority.setSessionAccess(scenario.ownerSession, { allowed: true, expiresAt: Date.now() + 30 * 60_000 });
  await scenario.owner.setOffline(false);
  await page.evaluate((session) => (globalThis as BrowserGlobal).syncFixture.open("owner", session), scenario.ownerSession);
  assert.equal(await exported(page, scenario.noteId), before, "failed opening invalidates access without deleting the draft");
}

async function accessJourney(scenario: BrowserScenario) {
  let page = scenario.page;
  await page.getByLabel("Title", { exact: true }).fill("unsaved text before expiry");
  scenario.authority.setSessionAccess(scenario.ownerSession, { allowed: true, expiresAt: Date.now() + 5_000 });
  await page.evaluate((session) => (globalThis as BrowserGlobal).syncFixture.refreshCredentials(session), scenario.ownerSession);
  await page.evaluate(() => { (globalThis as BrowserGlobal).syncFixture.advanceClock(6_000); });
  await page.waitForFunction(() => !(globalThis as BrowserGlobal).syncFixture.state().accessAllowed);
  assert.deepEqual(await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().read(id), scenario.noteId),
    { kind: "unavailable", reason: { code: "notes.access-expired" } });
  assert.deepEqual(await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().exportDraft(id), scenario.noteId),
    { kind: "refused", reason: { code: "notes.access-expired" } });
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), "");
  await page.locator("#discard-close").waitFor({ state: "visible" });
  await press(page, "discard-close");
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().account), null);
  scenario.ownerSession = scenario.authority.rotateSession("owner");
  await page.getByLabel("Test session").fill(scenario.ownerSession);
  await press(page, "open-account");
  assert.equal((await view(page, scenario.noteId)).draft?.title, "v2 draft after recovery");
  const mismatch = await page.evaluate(async (session) => {
    try { await (globalThis as BrowserGlobal).syncFixture.refreshCredentials(session); return false; }
    catch { return true; }
  }, scenario.authority.otherSession);
  assert.equal(mismatch, true);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().account), "owner");
  await page.evaluate(async (session) => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    await fixture.refreshCredentials(session);
    await fixture.connect();
  }, scenario.ownerSession);
  await page.waitForFunction(() => (globalThis as BrowserGlobal).syncFixture.state().connected);
  // Revoke an already connected, freshly credentialled session. The upload's
  // HTTP403, rather than a later explicit credentials request, must seal access.
  scenario.authority.setSessionAccess(scenario.ownerSession, { allowed: false });
  const deniedUpload = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/rename" && response.status() === 403);
  const admitted = await page.evaluate(async (id) => {
    const client = (globalThis as BrowserGlobal).syncFixture.client();
    const current = await client.read(id);
    if (current.kind !== "available" || current.value.draft === null) { throw new Error("Expected authorized retained draft"); }
    const saved = await client.saveDraft({ noteId: id, title: "work retained across revocation",
      expectedDraftRevision: current.value.draft.revision });
    if (saved.kind !== "saved") { throw new Error("Expected local admission before known denial"); }
    return client.submitDraft({ noteId: id, draftRevision: saved.revision });
  }, scenario.noteId);
  assert.equal(admitted.kind, "admitted");
  await deniedUpload;
  await page.waitForFunction(() => !(globalThis as BrowserGlobal).syncFixture.state().accessAllowed);
  const retained = await queueBytes(page);
  assert.notEqual(retained, "null");
  assert.deepEqual(await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().exportDraft(id), scenario.noteId),
    { kind: "refused", reason: { code: "notes.access-expired" } });
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), "");
  assert.deepEqual((await scenario.pool.query("SELECT title, revision FROM notes WHERE id = $1", [scenario.noteId])).rows,
    [{ title: "v2 draft after recovery", revision: 4 }]);
  await scenario.owner.setOffline(true);
  await restartOffline(scenario);
  page = scenario.page;
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().accessAllowed), false);
  assert.deepEqual(await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().read(id), scenario.noteId),
    { kind: "unavailable", reason: { code: "notes.access-expired" } });
  assert.equal(await queueBytes(page), retained, "known revoke cannot erase or rebind the queue");
  scenario.authority.setSessionAccess(scenario.ownerSession, { allowed: true, expiresAt: Date.now() + 30 * 60_000 });
  await scenario.owner.setOffline(false);
  await page.getByLabel("Test session").fill(scenario.ownerSession);
  await press(page, "connect");
  await waitReceipt(page, admitted.requestId, "committed");
  await waitProjection(page, scenario.noteId, 5);
  await drained(page);
  await refusedOpenCannotRestoreLease(scenario);
  scenario.completed.push("timed expiry, explicit editor discard, rotation, upload403 and open403 invalidation across offline reopen");
}

async function isolationJourney(scenario: BrowserScenario) {
  const page = scenario.page;
  const stranger = await launch(scenario, join(scenario.directory, "stranger-profile"), false);
  const otherPage = await openPage(stranger, scenario, scenario.url);
  await otherPage.evaluate(async (session) => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    await fixture.open("other", session);
    await fixture.connect();
  }, scenario.authority.otherSession);
  await waitProjection(otherPage, scenario.hiddenId, 1);
  assert.ok(!(await otherPage.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes()))
    .some((row) => row.id === scenario.noteId));
  const denied = { requestId: randomUUID(), noteId: scenario.noteId, expectedRevision: 5, title: "foreign edit" };
  await otherPage.evaluate((intent) => (globalThis as BrowserGlobal).syncFixture.enqueue(intent), denied);
  await waitReceipt(otherPage, denied.requestId, "denied");
  await drained(otherPage);
  assert.equal(await otherPage.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().accessAllowed), true,
    "business denied is not authentication revocation");
  assert.deepEqual((await scenario.pool.query("SELECT title, revision FROM notes WHERE id = $1", [scenario.noteId])).rows,
    [{ title: "work retained across revocation", revision: 5 }]);
  // Prepare another account in the owner's same browser profile, then switch
  // between those existing partitions while offline with an owner command pending.
  await page.locator("#account").selectOption("other");
  await page.getByLabel("Test session").fill(scenario.authority.otherSession);
  await press(page, "open-account");
  assert.deepEqual(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes()), []);
  assert.deepEqual(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.receipts()), []);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.pending()), false);
  await press(page, "connect");
  await waitProjection(page, scenario.hiddenId, 1);
  await page.locator("#account").selectOption("owner");
  await press(page, "open-cached");
  await scenario.owner.setOffline(true);
  const command = { requestId: randomUUID(), noteId: scenario.noteId, expectedRevision: 5, title: "owner queue after account switch" };
  await page.evaluate((intent) => (globalThis as BrowserGlobal).syncFixture.enqueue(intent), command);
  const bytes = await queueBytes(page);
  await page.locator("#account").selectOption("other");
  await press(page, "open-cached");
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.pending()), false);
  assert.ok(!(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes()))
    .some((row) => row.id === scenario.noteId));
  await scenario.owner.setOffline(false);
  await page.getByLabel("Test session").fill(scenario.authority.otherSession);
  await press(page, "connect");
  await waitProjection(page, scenario.hiddenId, 1);
  assert.equal(scenario.authority.attempts.has(command.requestId), false);
  await page.locator("#account").selectOption("owner");
  await press(page, "open-cached");
  assert.equal(await queueBytes(page), bytes);
  assert.ok(!(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes()))
    .some((row) => row.id === scenario.hiddenId));
  await page.getByLabel("Test session").fill(scenario.ownerSession);
  await press(page, "connect");
  await waitReceipt(page, command.requestId, "committed");
  await waitProjection(page, scenario.noteId, 6);
  await drained(page);
  assert.deepEqual((await scenario.pool.query("SELECT owner_id, title, revision FROM notes WHERE id = $1", [scenario.noteId])).rows,
    [{ owner_id: "fixture-owner", title: command.title, revision: 6 }]);
  await Promise.all([
    page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close()),
    otherPage.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close()),
  ]);
  scenario.completed.push("independent owner isolation, business denial and offline account switch with pending queue");
}

async function offlineEditor(scenario: BrowserScenario, noteId: string, title: string, name: string) {
  const context = await launch(scenario, join(scenario.directory, name), false);
  const page = await openPage(context, scenario, scenario.url);
  await page.getByLabel("Test session").fill(scenario.ownerSession);
  await press(page, "open-account");
  await press(page, "connect");
  await waitProjection(page, noteId, 1);
  await page.getByLabel("Note ID").fill(noteId);
  await press(page, "select-note");
  await press(page, "disconnect");
  await context.setOffline(true);
  await saveTitle(page, title);
  await press(page, "send-draft");
  const submission = (await view(page, noteId)).submission;
  assert.ok(submission !== null);
  assert.equal(submission.state, "pending-or-unknown");
  assert.equal(scenario.authority.attempts.has(submission.requestId), false);
  return { context, page, title, requestId: submission.requestId };
}

async function concurrentEditorJourney(t: Parameters<typeof flowEvidence>[0], scenario: BrowserScenario) {
  const noteId = randomUUID();
  await scenario.pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'shared browser original', 1)", [noteId]);
  const a = await offlineEditor(scenario, noteId, "browser A offline", "concurrent-a");
  const b = await offlineEditor(scenario, noteId, "browser B offline", "concurrent-b");
  assert.notEqual(a.requestId, b.requestId);
  scenario.authority.loseNextAcknowledgement();
  await Promise.all([a, b].map(async (editor) => {
    await editor.context.setOffline(false);
    await press(editor.page, "connect");
    await drained(editor.page);
    await waitProjection(editor.page, noteId, 2);
  }));
  const rows = (await scenario.pool.query<{ request_id: string; status: string }>(
    "SELECT request_id, status FROM command_receipts WHERE actor = 'fixture-owner' AND request_id = ANY($1::uuid[])",
    [[a.requestId, b.requestId]])).rows;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.status).toSorted(), ["committed", "conflict"]);
  const winner = rows.some((row) => row.request_id === a.requestId && row.status === "committed") ? a : b;
  const loser = winner === a ? b : a;
  assert.ok((scenario.authority.attempts.get(winner.requestId) ?? 0) >= 2);
  await waitReceipt(loser.page, loser.requestId, "conflict");
  await loser.page.locator("#resolve-conflict").waitFor({ state: "visible" });
  assert.equal(await loser.page.getByLabel("Title", { exact: true }).inputValue(), loser.title);
  assert.equal((await view(loser.page, noteId)).draft?.title, loser.title);
  await press(loser.page, "resolve-conflict");
  const resolution = (await view(loser.page, noteId)).submission;
  assert.ok(resolution !== null);
  assert.notEqual(resolution.requestId, loser.requestId);
  await waitReceipt(loser.page, resolution.requestId, "committed");
  await drained(loser.page);
  await Promise.all([a, b].map((editor) => waitProjection(editor.page, noteId, 3)));
  assert.deepEqual((await scenario.pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows,
    [{ title: loser.title, revision: 3 }]);
  await waitReceipt(loser.page, loser.requestId, "conflict");
  await flowEvidence(t, "browser-concurrent-editors", {
    originalRequests: [a.requestId, b.requestId], winner: winner.requestId, conflict: loser.requestId,
    resolution: resolution.requestId, finalRevision: 3, independentChromiumProfiles: 2,
  });
  await Promise.all([a, b].map(async (editor) => {
    await editor.page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close());
    await editor.context.close();
  }));
  scenario.completed.push("two independent offline Chromium editors, lost ACK, explicit conflict resolution and convergence");
}

async function destructiveStorageJourney(t: Parameters<typeof flowEvidence>[0], scenario: BrowserScenario) {
  const noteId = randomUUID();
  await scenario.pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'storage original', 1)", [noteId]);
  const editor = await offlineEditor(scenario, noteId, "exportable offline input", "storage-pressure");
  const { context, page } = editor;
  const quota = await originQuotaJourney(context, page, noteId);
  await saveTitle(page, "newer exported text after quota reset");
  const backup = await exported(page, noteId);
  assert.match(backup, /newer exported text after quota reset/u);
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close());
  await clearDisposableOrigin(context, page);
  await context.setOffline(false);
  await page.reload();
  await ready(page);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().account), null);
  const cached = await page.evaluate(async () => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    try { await fixture.openCached("owner"); return "unexpected-open"; }
    catch { return fixture.state().error; }
  });
  assert.equal(cached, "browser.cached-scope-unavailable");
  await page.getByLabel("Test session").fill(scenario.ownerSession);
  await press(page, "open-account");
  await press(page, "connect");
  await waitProjection(page, noteId, 1);
  await page.getByLabel("Note ID").fill(noteId);
  await press(page, "select-note");
  const fresh = await view(page, noteId);
  assert.equal(fresh.draft, null, "cleared origin does not pretend to recover erased data");
  assert.equal(fresh.submission, null);
  assert.equal(await queueBytes(page), "null");
  assert.equal(scenario.authority.attempts.has(editor.requestId), false);
  assert.deepEqual((await scenario.pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows,
    [{ title: "storage original", revision: 1 }]);
  // Explicit user action using the exported text, never an automatic replay.
  await saveTitle(page, "newer exported text after quota reset");
  await press(page, "send-draft");
  const restored = (await view(page, noteId)).submission;
  assert.ok(restored !== null);
  assert.notEqual(restored.requestId, editor.requestId);
  await waitReceipt(page, restored.requestId, "committed");
  await waitProjection(page, noteId, 2);
  await drained(page);
  assert.equal(scenario.authority.attempts.has(editor.requestId), false);
  assert.deepEqual((await scenario.pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows,
    [{ title: "newer exported text after quota reset", revision: 2 }]);
  await flowEvidence(t, "browser-storage-pressure-and-clear", {
    quota, originalRequest: editor.requestId, explicitRecoveryRequest: restored.requestId,
    oldCommandForwarded: false, freshProjectionRevision: 1, recoveredRevision: 2,
    recoverySource: "explicit exported draft text, manually re-entered",
  });
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close());
  await context.close();
  scenario.completed.push("actual Chromium origin quota refusal, deliberate site data deletion, fresh projection and explicit exported-draft recovery");
}

async function inspectCacheAndSecrets(scenario: BrowserScenario) {
  const cached = await scenario.page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) { urls.push(request.url); }
    }
    return urls;
  });
  assert.ok(cached.some((url) => new URL(url).pathname.endsWith(".wasm")));
  assert.ok(!cached.some((url) => ["/credentials", "/rename"].includes(new URL(url).pathname)));
  const values = await scenario.page.evaluate(() => Object.values(localStorage).join("\n"));
  for (const secret of [scenario.authority.session, scenario.authority.otherSession, scenario.ownerSession]) {
    assert.equal(values.includes(secret), false, "bearers are never retained in local storage");
  }
}

await test("production Chromium app preserves offline work across process restart, update, recovery and account lifecycle",
  { timeout: 600_000 }, async (t) => {
    const key = process.env.PS_CLIENT_AUTH_KEY;
    assert.ok(key !== undefined && key.length > 0, "Run the isolated service fixture");
    const resources: BrowserResources = { cleanup: [], pageErrors: [] };
    t.after(async () => {
      const failures: unknown[] = [];
      for (const close of resources.cleanup.toReversed()) {
        try { await close(); } catch (failure) { failures.push(failure); }
      }
      if (failures.length > 0) { throw new AggregateError(failures, "Browser fixture cleanup failed"); }
    });
    const directory = await mkdtemp(join(tmpdir(), "sync-offline-browser-"));
    resources.cleanup.push(() => rm(directory, { recursive: true, force: true }));
    const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture" });
    resources.cleanup.push(() => pool.end());
    const authority = await startAuthority(pool, "http://127.0.0.1:8080", Buffer.from(key, "base64url"));
    resources.cleanup.push(() => authority.close());
    const v1 = join(directory, "v1");
    const v2 = join(directory, "v2");
    const builds = [await buildBrowserReference(v1, 1), await buildBrowserReference(v2, 2)];
    assert.notEqual(builds[0]?.precacheSha256, builds[1]?.precacheSha256);
    const served = join(directory, "served");
    await cp(v1, served, { recursive: true });
    const server = await serveBrowserReference(served, authority.api);
    resources.cleanup.push(() => server.close());
    const profile = join(directory, "owner-profile");
    const owner = await launch(resources, profile, false);
    const page = await openPage(owner, resources, server.url);
    const noteId = randomUUID();
    const hiddenId = randomUUID();
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'browser initial', 1), ($2, 'fixture-other', 'other note', 1)",
      [noteId, hiddenId]);
    const scenario: BrowserScenario = {
      ...resources, pool, authority, directory, profile, served, v2, url: server.url,
      noteId, hiddenId, owner, page, ownerSession: authority.session, restarts: 0,
      output: process.env.SYNC_QUALIFICATION_OUTPUT, completed: [],
    };
    const original = await coldOfflineJourney(scenario);
    t.diagnostic(scenario.completed.at(-1) ?? "cold startup");
    await updateJourney(scenario, original);
    await recoveryJourney(scenario, original);
    t.diagnostic(scenario.completed.at(-1) ?? "update and storage recovery");
    await closeRecoveryJourney(scenario, original);
    t.diagnostic(scenario.completed.at(-1) ?? "close recovery");
    await settlementJourney(scenario, original);
    t.diagnostic(scenario.completed.at(-1) ?? "settlement");
    await accessJourney(scenario);
    t.diagnostic(scenario.completed.at(-1) ?? "current access");
    await isolationJourney(scenario);
    await inspectCacheAndSecrets(scenario);
    await concurrentEditorJourney(t, scenario);
    await destructiveStorageJourney(t, scenario);
    assert.deepEqual(resources.pageErrors, [], "no unhandled browser application errors");
    assert.equal(scenario.restarts, 3);
    if (scenario.output !== undefined) {
      await mkdir(scenario.output, { recursive: true });
      await writeFile(join(scenario.output, "browser-builds.json"), JSON.stringify({
        format: 1, profile: "chromium-simple-opfs-cooperative-host",
        builds, coldProcessRestarts: scenario.restarts, completed: scenario.completed,
        storageFailure: "SQLite query_only rejected real writes; physical quota and eviction are not asserted",
        closeFailure: "A one-shot public PowerSync closing listener rejects; explicit UI retry reaches native close before reopen",
      }, null, 2) + "\n");
    }
  });

await test("bounded recovery Host preserves original work and explicit recovery UX without claiming restored replication",
  { timeout: 600_000 }, browserRetentionJourney);
