import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { BrowserContext, Page } from "playwright";
import { Pool } from "pg";
import { startAuthority } from "./authority.ts";
import { buildBrowserReference, serveBrowserReference } from "./browser-build.ts";
import { drained, launch, openPage, ready, view, waitProjection, waitReceipt } from "./browser-flow.test-support.ts";
import type { BrowserResources } from "./browser-flow.test-support.ts";
import { queueBytes } from "./browser-recovery.test-support.ts";
import type { BrowserGlobal } from "./browser-recovery.test-support.ts";
import { eventually, flowEvidence } from "./replication.test-support.ts";

async function newTab(context: BrowserContext, resources: BrowserResources, url: string): Promise<Page> {
  const page = await context.newPage();
  page.on("pageerror", (failure) => { resources.pageErrors.push(failure.message); });
  await page.goto(url);
  await ready(page);
  return page;
}

async function connect(page: Page, session: string) {
  const result = await page.evaluate(async (token) => {
    const host = (globalThis as BrowserGlobal).syncFixture;
    if (host.state().account === null) { await host.open("owner", token); }
    else { await host.refreshCredentials(token); }
    return host.connect();
  }, session);
  assert.equal(result.kind, "started");
}

async function save(page: Page, noteId: string, title: string, revision: number) {
  return page.evaluate((input) => (globalThis as BrowserGlobal).syncFixture.client().saveDraft(input),
    { noteId, title, expectedDraftRevision: revision });
}

async function send(page: Page, noteId: string, draftRevision: number) {
  return page.evaluate((input) => (globalThis as BrowserGlobal).syncFixture.client().submitDraft(input), { noteId, draftRevision });
}

export async function browserMultiTabJourney(t: TestContext) {
  const key = process.env.PS_CLIENT_AUTH_KEY;
  assert.ok(key !== undefined && key.length > 0, "Run the disposable service fixture");
  const resources: BrowserResources = { cleanup: [], pageErrors: [] };
  t.after(async () => {
    const failures: unknown[] = [];
    for (const close of resources.cleanup.toReversed()) {
      try { await close(); } catch (failure) { failures.push(failure); }
    }
    if (failures.length > 0) { throw new AggregateError(failures, "Shared browser fixture cleanup failed"); }
  });
  const directory = await mkdtemp(join(tmpdir(), "sync-shared-browser-"));
  resources.cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture" });
  resources.cleanup.push(() => pool.end());
  const targetId = "shared-" + randomUUID();
  const authority = await startAuthority(pool, "http://127.0.0.1:8080", Buffer.from(key, "base64url"), { targetId });
  resources.cleanup.push(authority.close);
  const assets = join(directory, "assets");
  await buildBrowserReference(assets, 2, { profile: "multi-tab", targetId });
  const server = await serveBrowserReference(assets, authority.handleRequest, { port: 0 });
  resources.cleanup.push(server.close);
  const profile = join(directory, "browser-profile");
  const noteId = randomUUID();
  const otherNoteId = randomUUID();
  await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'first original', 1), ($2, 'fixture-owner', 'second original', 1)",
    [noteId, otherNoteId]);

  let context = await launch(resources, profile, false);
  let first = await openPage(context, resources, server.url);
  await connect(first, authority.session);
  await waitProjection(first, noteId, 1);
  await waitProjection(first, otherNoteId, 1);
  await first.waitForFunction(() => (globalThis as BrowserGlobal).syncFixture.state().assetsReady && navigator.serviceWorker.controller !== null);
  let second = await newTab(context, resources, server.url);
  await connect(second, authority.session);
  await waitProjection(second, noteId, 1);
  await waitProjection(second, otherNoteId, 1);
  await first.evaluate(() => (globalThis as BrowserGlobal).syncFixture.disconnect());
  await context.setOffline(true);

  const saved = await Promise.all([save(first, noteId, "first tab draft", 0), save(second, noteId, "second tab draft", 0)]);
  assert.equal(saved.filter((result) => result.kind === "saved").length, 1);
  assert.equal(saved.filter((result) => result.kind === "refused" && result.reason.code === "notes.stale-draft").length, 1);
  const draft = (await view(first, noteId)).draft;
  assert.ok(draft !== null && draft.revision === 1);
  assert.deepEqual((await view(second, noteId)).draft, draft);
  const admitted = await Promise.all([send(first, noteId, 1), send(second, noteId, 1)]);
  const one = admitted[0];
  const two = admitted[1];
  assert.ok(one?.kind === "admitted" && two?.kind === "admitted");
  assert.equal(one.requestId, two.requestId, "both tabs retain one immutable request identity");
  assert.notEqual(one.repeated, two.repeated);
  assert.deepEqual(await save(second, otherNoteId, "other tab original", 0), { kind: "saved", revision: 1 });
  const other = await send(second, otherNoteId, 1);
  assert.equal(other.kind, "admitted");
  const original = await queueBytes(first);
  assert.notEqual(original, "null");
  assert.equal(await queueBytes(second), original, "both pages observe the same FIFO head");
  assert.equal(authority.attempts.size, 0);
  // Actual tab close without the Host's orderly disposer; the other tab still
  // reads the original durable queue. Cold restart then reopens that same file.
  await first.close();
  assert.equal(await queueBytes(second), original);
  await context.close();
  context = await launch(resources, profile, true);
  first = await openPage(context, resources, server.url);
  assert.equal(await queueBytes(first), original);
  assert.deepEqual((await view(first, noteId)).draft, draft);
  assert.equal((await view(first, otherNoteId)).submission?.requestId, other.requestId);
  await context.setOffline(false);
  authority.loseNextAcknowledgement();
  await connect(first, authority.session);
  await drained(first);
  await waitReceipt(first, one.requestId, "committed");
  await waitReceipt(first, other.requestId, "committed");
  await waitProjection(first, noteId, 2);
  await waitProjection(first, otherNoteId, 2);
  assert.ok((authority.attempts.get(one.requestId) ?? 0) >= 2, "lost response caused original retry");
  assert.equal(authority.attempts.get(other.requestId), 1);
  assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows,
    [{ title: draft.title, revision: 2 }]);

  second = await newTab(context, resources, server.url);
  await connect(second, authority.session);
  await waitProjection(second, noteId, 2);
  await second.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close());
  await second.close();
  // The remaining connected tab must keep a usable engine connection after
  // the most recently connected provider leaves, without reconnecting it.
  assert.deepEqual(await save(first, noteId, "remaining tab edit", 1), { kind: "saved", revision: 2 });
  const final = await send(first, noteId, 2);
  assert.equal(final.kind, "admitted");
  await drained(first);
  await waitReceipt(first, final.requestId, "committed");
  await waitProjection(first, noteId, 3);
  assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows,
    [{ title: "remaining tab edit", revision: 3 }]);
  assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = ANY($1::uuid[])",
    [[one.requestId, other.requestId, final.requestId]])).rowCount, 3);

  second = await newTab(context, resources, server.url);
  await connect(second, authority.session);
  authority.setSessionAccess(authority.session, { allowed: false });
  await assert.rejects(second.evaluate((token) => (globalThis as BrowserGlobal).syncFixture.refreshCredentials(token), authority.session));
  await eventually(async () => !(await first.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().accessAllowed)),
    "shared lease denial fences other open tab");
  assert.deepEqual(await first.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().read(id), noteId),
    { kind: "unavailable", reason: { code: "notes.access-expired" } });
  assert.deepEqual(await save(first, noteId, "denied tab edit", 2), { kind: "refused", reason: { code: "notes.access-expired" } });
  assert.equal(await first.evaluate(() => (globalThis as BrowserGlobal).syncFixture.pending()), false);
  assert.deepEqual(resources.pageErrors, []);
  await flowEvidence(t, "browser-shared-tab-writers", {
    pages: 2, persistentProfile: true, sameDraftAdmission: one.requestId,
    staleDraftRefused: true, separateNoteAdmission: other.requestId,
    queueRetainedAfterTabClose: true, coldOfflineReopen: true,
    ownerEffects: 3, ownerReceipts: 3, remainingProviderContinued: true,
    crossTabAccessRefused: true,
  });
}
