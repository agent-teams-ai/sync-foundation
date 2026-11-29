import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { Pool } from "pg";
import type { NotesAuthorityTestHandle } from "./authority.composition-contracts.ts";
import { clearDisposableOrigin, originQuotaJourney, readExportedTitle } from "./browser-storage.test-support.ts";
import { drained, launch, openPage, saveTitle, view, waitProjection, waitReceipt } from "./browser-flow.test-support.ts";
import type { BrowserResources } from "./browser-flow.test-support.ts";
import { exported, press, queueBytes } from "./browser-recovery.test-support.ts";
import type { BrowserGlobal } from "./browser-recovery.test-support.ts";
import { flowEvidence } from "./replication.test-support.ts";

interface EditorScenario extends BrowserResources {
  readonly pool: Pool;
  readonly authority: NotesAuthorityTestHandle;
  readonly directory: string;
  readonly url: string;
  readonly ownerSession: string;
  readonly completed: string[];
}

async function offlineEditor(scenario: EditorScenario, noteId: string, title: string, name: string) {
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

export async function concurrentEditorJourney(t: TestContext, scenario: EditorScenario) {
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
  await Promise.all([a, b].map(async (editor) => {
    await waitProjection(editor.page, noteId, 3);
    assert.deepEqual((await view(editor.page, noteId)).projection, { title: loser.title, revision: 3 });
  }));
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

export async function destructiveStorageJourney(t: TestContext, scenario: EditorScenario) {
  const noteId = randomUUID();
  await scenario.pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'storage original', 1)", [noteId]);
  const editor = await offlineEditor(scenario, noteId, "exportable offline input", "storage-pressure");
  let { context, page } = editor;
  const quota = await originQuotaJourney(context, page, noteId);
  await saveTitle(page, "newer exported text after quota reset");
  const backup = await exported(page, noteId);
  const recoveredTitle = readExportedTitle(backup, noteId);
  assert.equal(recoveredTitle, "newer exported text after quota reset");
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close());
  await clearDisposableOrigin(context, page);
  await context.close();
  context = await launch(scenario, join(scenario.directory, "storage-pressure"), false);
  page = await openPage(context, scenario, scenario.url);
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
  // Explicit user action from the retained export, never an automatic replay.
  await saveTitle(page, recoveredTitle);
  await press(page, "send-draft");
  const restored = (await view(page, noteId)).submission;
  assert.ok(restored !== null);
  assert.notEqual(restored.requestId, editor.requestId);
  await waitReceipt(page, restored.requestId, "committed");
  await waitProjection(page, noteId, 2);
  await drained(page);
  assert.equal(scenario.authority.attempts.has(editor.requestId), false);
  assert.deepEqual((await scenario.pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows,
    [{ title: recoveredTitle, revision: 2 }]);
  await flowEvidence(t, "browser-storage-pressure-and-clear", {
    quota, originalRequest: editor.requestId, explicitRecoveryRequest: restored.requestId,
    oldCommandForwarded: false, freshProjectionRevision: 1, recoveredRevision: 2,
    recoverySource: "parsed explicit exported draft text, manually re-entered",
  });
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close());
  await context.close();
  scenario.completed.push("actual Chromium origin quota refusal, deliberate site data deletion, fresh projection and explicit exported-draft recovery");
}

