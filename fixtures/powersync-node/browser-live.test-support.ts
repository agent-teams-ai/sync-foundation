import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { Pool } from "pg";
import { build } from "vite";
import { startAuthority } from "./authority.ts";
import { serveBrowserReference } from "./browser-build.ts";
import { launch } from "./browser-flow.test-support.ts";
import type { BrowserResources } from "./browser-flow.test-support.ts";
import { eventually, flowEvidence } from "./replication.test-support.ts";
import type { LiveBrowser } from "./browser-live.ts";
import type { Page } from "playwright";
import type { RenameIntent } from "./notes.ts";

type LiveGlobal = typeof globalThis & {
  liveBrowser: LiveBrowser;
  provider: Awaited<ReturnType<LiveBrowser["openProvider"]>>;
  observer: Awaited<ReturnType<LiveBrowser["openObserver"]>>;
};

type Owner = Awaited<ReturnType<typeof startAuthority>>;

async function verifyReceiverRefusal(owner: Owner, pool: Pool, session: string, intent: RenameIntent) {
  const response = await fetch(new URL("/rename", owner.api), {
    method: "POST", headers: { Authorization: "Bearer " + session, "Content-Type": "application/json" },
    body: JSON.stringify(intent),
  });
  assert.equal(response.status, 403);
  await response.body?.cancel();
  assert.equal(owner.attempts.has(intent.requestId), false);
  assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [intent.noteId])).rows,
    [{ title: "before", revision: 1 }]);
}

async function revokePending(input: { readonly provider: Page; readonly observer: Page; readonly owner: Owner;
  readonly pool: Pool; readonly session: string; readonly intent: RenameIntent }) {
  const { provider, observer, owner, pool, session, intent } = input;
  await observer.evaluate(value => (globalThis as LiveGlobal).observer.enqueue(value), intent);
  await provider.evaluate(() => (globalThis as LiveGlobal).provider.revocationEntered());
  const original = await observer.evaluate(() => (globalThis as LiveGlobal).observer.queueBytes());
  assert.notEqual(original, "null");
  owner.setSessionAccess(session, { allowed: false });
  await provider.evaluate(() => { (globalThis as LiveGlobal).provider.releaseRevocation(); });
  await provider.evaluate(() => (globalThis as LiveGlobal).provider.revocationRefused());
  assert.equal(await observer.evaluate(() => (globalThis as LiveGlobal).observer.queueBytes()), original);
  assert.deepEqual(await observer.evaluate(id => (globalThis as LiveGlobal).observer.receipts(id), intent.requestId), []);
  assert.deepEqual(await observer.evaluate(value => (globalThis as LiveGlobal).observer.saveDraft(value),
    { noteId: intent.noteId, title: "revoked edit", expectedDraftRevision: 0 }),
    { kind: "refused", reason: { code: "notes.access-expired" } });
  assert.equal(owner.attempts.has(intent.requestId), false);
  assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [intent.noteId])).rows,
    [{ title: "before", revision: 1 }]);
  return original;
}

async function verifyBrowserReopen(input: { readonly resources: BrowserResources; readonly profile: string;
  readonly url: string; readonly target: string; readonly owner: Owner; readonly revokedSession: string;
  readonly original: string; readonly first: RenameIntent; readonly revoked: RenameIntent; readonly draft: unknown }) {
  const { resources, profile, url, target, owner, revokedSession, original, first, revoked, draft } = input;
  const context = await launch(resources, profile, false);
  const page = context.pages()[0] ?? await context.newPage();
  page.on("pageerror", error => { resources.pageErrors.push(error.message); });
  await page.goto(url);
  await page.waitForFunction(() => "liveBrowser" in globalThis);
  const current = owner.rotateSession("owner");
  const open = (scope: { readonly target: string; readonly session: string }) => page.evaluate(async value => {
    const g = globalThis as LiveGlobal;
    g.observer = await g.liveBrowser.openObserver(value.target, value.session);
  }, scope);
  await assert.rejects(open({ target, session: revokedSession }), /browser.access-denied/u);
  await assert.rejects(open({ target: target + "-wrong", session: current }), /browser.scope-mismatch/u);
  await assert.rejects(open({ target, session: owner.otherSession }), /browser.scope-mismatch/u);
  await open({ target, session: current });
  try {
    assert.equal(await page.evaluate(() => (globalThis as LiveGlobal).observer.queueBytes()), original);
    assert.equal(await page.evaluate(() => (globalThis as LiveGlobal).observer.head()), revoked.requestId);
    assert.deepEqual(await page.evaluate(id => (globalThis as LiveGlobal).observer.exportDraft(id), first.noteId), draft);
    assert.deepEqual(await page.evaluate(id => (globalThis as LiveGlobal).observer.receipts(id), first.requestId), [{ status: "committed" }]);
    assert.deepEqual(await page.evaluate(id => (globalThis as LiveGlobal).observer.receipts(id), revoked.requestId), []);
    assert.equal(owner.attempts.has(revoked.requestId), false);
  } finally { await page.evaluate(() => (globalThis as LiveGlobal).observer.close()); }
  await context.close();
}

export async function browserLiveJourney(t: TestContext) {
  const key = process.env.PS_CLIENT_AUTH_KEY;
  assert.ok(key !== undefined && key.length > 0);
  const resources: BrowserResources = { cleanup: [], pageErrors: [] };
  t.after(async () => {
    const errors: unknown[] = [];
    for (const close of resources.cleanup.toReversed()) {
      try { await close(); } catch (error) { errors.push(error); }
    }
    if (errors.length > 0) { throw new AggregateError(errors, "browser live cleanup"); }
  });
  const dir = await mkdtemp(join(tmpdir(), "sync-browser-live-"));
  resources.cleanup.push(() => rm(dir, { recursive: true, force: true }));
  const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture" });
  resources.cleanup.push(() => pool.end());
  const target = "live-" + randomUUID();
  const owner = await startAuthority(pool, "http://127.0.0.1:8080", Buffer.from(key, "base64url"), { targetId: target });
  resources.cleanup.push(() => owner.close());
  const assets = join(dir, "assets");
  // Test-only entry, not a second PWA or production provider.
  await build({ configFile: false, root: import.meta.dirname, publicDir: false, logLevel: "warn",
    worker: { format: "es" }, build: { outDir: assets, emptyOutDir: true, assetsInlineLimit: 0,
      rolldownOptions: { input: join(import.meta.dirname, "browser-live.html") } } });
  const server = await serveBrowserReference(assets, owner.handleRequest, { port: 0 });
  resources.cleanup.push(server.close);
  const profile = join(dir, "profile");
  const url = server.url.replace("/browser.html", "/browser-live.html");
  const context = await launch(resources, profile, false);
  const provider = context.pages()[0] ?? await context.newPage();
  const observer = await context.newPage();
  for (const page of [provider, observer]) {
    page.on("pageerror", error => { resources.pageErrors.push(error.message); });
    await page.goto(url);
    await page.waitForFunction(() => "liveBrowser" in globalThis);
  }
  const first = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "A committed" };
  const second = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "B committed" };
  const revoked = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "revoked B effect" };
  for (const intent of [first, second, revoked]) {
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'before', 1)", [intent.noteId]);
  }
  await provider.evaluate(async input => {
    const g = globalThis as LiveGlobal;
    g.provider = await g.liveBrowser.openProvider(input.target, input.session, input.id, input.revokedId);
  }, { target, session: owner.session, id: first.requestId, revokedId: revoked.requestId });
  await observer.evaluate(async input => {
    const g = globalThis as LiveGlobal;
    g.observer = await g.liveBrowser.openObserver(input.target, input.session);
  }, { target, session: owner.session });
  resources.cleanup.push(async () => {
    if (!observer.isClosed()) { await observer.evaluate(() => (globalThis as LiveGlobal).observer.close()); }
  });
  resources.cleanup.push(async () => {
    if (!provider.isClosed()) { await provider.evaluate(() => (globalThis as LiveGlobal).provider.close()); }
  });
  await eventually(async () => (await observer.evaluate(id => (globalThis as LiveGlobal).observer.notes(id), first.noteId)).length === 1,
    "real shared SQLite projection");
  await eventually(() => provider.evaluate(() => (globalThis as LiveGlobal).provider.state().connected), "native worker connected");
  assert.equal(await provider.evaluate(session => (globalThis as LiveGlobal).provider.wrongDatabase(session), owner.otherSession),
    "Live Sync database mismatch");
  assert.deepEqual(await provider.evaluate(() => (globalThis as LiveGlobal).provider.state().calls), []);
  const cdp = await context.newCDPSession(provider);
  async function sharedWorkers() {
    const { targetInfos } = await cdp.send("Target.getTargets");
    return targetInfos.filter(info => info.type === "shared_worker" && info.url.startsWith(new URL(server.url).origin))
      .map(info => info.targetId).toSorted();
  }
  const initialWorkers = await sharedWorkers();
  assert.ok(initialWorkers.length > 0, "Chromium must expose a real shared worker");
  assert.equal(await provider.evaluate(() => (globalThis as LiveGlobal).provider.incompatible()), "refused");
  assert.deepEqual(await provider.evaluate(() => (globalThis as LiveGlobal).provider.failedReleases()), []);
  assert.equal(await provider.evaluate(() => (globalThis as LiveGlobal).provider.failedPreparation()), "failed");
  assert.deepEqual(await provider.evaluate(() => (globalThis as LiveGlobal).provider.failedReleases()), ["broken"]);
  assert.equal(await provider.evaluate(() => (globalThis as LiveGlobal).provider.state().generation), "A");
  assert.equal(await provider.evaluate(() => (globalThis as LiveGlobal).provider.readCurrentCredentials()), true);
  assert.deepEqual(await sharedWorkers(), initialWorkers);
  assert.deepEqual(await observer.evaluate(value => (globalThis as LiveGlobal).observer.saveDraft(value),
    { noteId: first.noteId, title: first.title, expectedDraftRevision: 0 }), { kind: "saved", revision: 1 });
  await observer.evaluate(intent => (globalThis as LiveGlobal).observer.enqueue(intent), first);
  await provider.evaluate(() => (globalThis as LiveGlobal).provider.entered());
  assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [first.noteId])).rows,
    [{ title: first.title, revision: 2 }]);
  assert.equal(await observer.evaluate(() => (globalThis as LiveGlobal).observer.head()), first.requestId);
  assert.deepEqual(await observer.evaluate(value => (globalThis as LiveGlobal).observer.saveDraft(value),
    { noteId: first.noteId, title: "newer retained draft", expectedDraftRevision: 1 }), { kind: "saved", revision: 2 });
  const draft = await observer.evaluate(id => (globalThis as LiveGlobal).observer.exportDraft(id), first.noteId);
  assert.equal(draft.kind, "exported");
  await provider.evaluate(() => (globalThis as LiveGlobal).provider.beginDelayedCredentials());
  const bSession = owner.rotateSession("owner");
  assert.deepEqual(await provider.evaluate(session => (globalThis as LiveGlobal).provider.publish(session), bSession),
    { first: "unknown", reconciled: "committed" });
  assert.equal(await provider.evaluate(() => (globalThis as LiveGlobal).provider.releaseDelayedCredentials()),
    "Live Sync credential generation changed");
  assert.equal(await provider.evaluate(() => (globalThis as LiveGlobal).provider.readCurrentCredentials()), true);
  assert.equal((await fetch(new URL("/credentials", owner.api), { headers: { Authorization: "Bearer " + owner.session } })).status, 403);
  await verifyReceiverRefusal(owner, pool, owner.session, { ...revoked, requestId: randomUUID() });
  const held = await provider.evaluate(() => (globalThis as LiveGlobal).provider.state());
  assert.equal(held.connected, true);
  assert.equal(held.generation, "B");
  assert.deepEqual(held.calls, ["A:" + first.requestId]);
  assert.deepEqual(held.released, []);
  assert.ok(held.credentials.includes("A") && held.credentials.includes("B"));
  assert.deepEqual(await sharedWorkers(), initialWorkers);
  await observer.evaluate(intent => (globalThis as LiveGlobal).observer.enqueue(intent), second);
  await provider.evaluate(() => { (globalThis as LiveGlobal).provider.release(); });
  assert.equal(await provider.evaluate(() => (globalThis as LiveGlobal).provider.completed()), "committed");
  await eventually(async () => await observer.evaluate(() => (globalThis as LiveGlobal).observer.head()) === null,
    "actual browser shared worker retries and drains B");
  const final = await provider.evaluate(() => (globalThis as LiveGlobal).provider.state());
  assert.equal(final.connected, true);
  assert.deepEqual(final.released, ["A"]);
  assert.equal(final.lostBReceipt, true);
  assert.ok(final.calls.slice(1).length >= 2 && final.calls.slice(1).every(call => call === "B:" + second.requestId),
    JSON.stringify({ calls: final.calls, first: first.requestId, second: second.requestId,
      ownerAttempts: [owner.attempts.get(first.requestId), owner.attempts.get(second.requestId)] }));
  assert.equal(owner.attempts.get(first.requestId), 1);
  assert.ok((owner.attempts.get(second.requestId) ?? 0) >= 2);
  assert.deepEqual(await sharedWorkers(), initialWorkers);
  for (const intent of [first, second]) {
    assert.deepEqual(await observer.evaluate(id => (globalThis as LiveGlobal).observer.receipts(id), intent.requestId), [{ status: "committed" }]);
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [intent.noteId])).rows,
      [{ title: intent.title, revision: 2 }]);
  }
  assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = ANY($1::uuid[])", [[first.requestId, second.requestId]])).rowCount, 2);
  assert.deepEqual(await observer.evaluate(id => (globalThis as LiveGlobal).observer.exportDraft(id), first.noteId), draft);
  const original = await revokePending({ provider, observer, owner, pool, session: bSession, intent: revoked });
  assert.deepEqual(await sharedWorkers(), initialWorkers);
  await cdp.detach();
  await observer.evaluate(() => (globalThis as LiveGlobal).observer.close());
  await observer.close();
  assert.equal(await provider.evaluate(() => (globalThis as LiveGlobal).provider.close()), true);
  assert.deepEqual(await provider.evaluate(() => (globalThis as LiveGlobal).provider.releases()), ["A", "B"]);
  await provider.close();
  await context.close();
  await verifyBrowserReopen({ resources, profile, url, target, owner, revokedSession: bSession, original, first, revoked, draft });
  assert.deepEqual(resources.pageErrors, []);
  await flowEvidence(t, "connected-browser-live-sync", {
    sharedWorkerTargetIds: initialWorkers, sameWorkerAcrossPublicationAndRetry: true, nativeWorkerRetry: true,
    twoTabs: true, oneConnectedProvider: true, ownerEffects: 2, ownerReceipts: 2,
    heldASettledAfterPublication: true, oldCredentialsRefused: true, incompatibleRefused: true,
    staleNewEffectRefused: true, revokedPendingRetained: true, newerDraftRetained: true,
    compatiblePreparationFailedWithCleanup: true, delayedOldCredentialRefused: true, foreignDatabaseRefused: true,
    wrongTargetAndActorRefused: true, cleanReopenRetainedOriginal: true, generationsReleasedExactlyOnce: true,
    scope: "cooperative browser TEST Host with a real PostgreSQL receiver and PowerSync SharedWorker",
  });
}
