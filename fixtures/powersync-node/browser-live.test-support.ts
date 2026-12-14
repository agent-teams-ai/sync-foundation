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

type LiveGlobal = typeof globalThis & {
  liveBrowser: LiveBrowser;
  provider: Awaited<ReturnType<LiveBrowser["openProvider"]>>;
  observer: Awaited<ReturnType<LiveBrowser["openObserver"]>>;
};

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
  const context = await launch(resources, join(dir, "profile"), false);
  const provider = context.pages()[0] ?? await context.newPage();
  const observer = await context.newPage();
  for (const page of [provider, observer]) {
    page.on("pageerror", error => { resources.pageErrors.push(error.message); });
    await page.goto(server.url.replace("/browser.html", "/browser-live.html"));
    await page.waitForFunction(() => "liveBrowser" in globalThis);
  }
  const first = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "A committed" };
  const second = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "B committed" };
  for (const intent of [first, second]) {
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'before', 1)", [intent.noteId]);
  }
  await provider.evaluate(async input => {
    const g = globalThis as LiveGlobal;
    g.provider = await g.liveBrowser.openProvider(input.target, input.session, input.id);
  }, { target, session: owner.session, id: first.requestId });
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
  const cdp = await context.newCDPSession(provider);
  async function sharedWorkers() {
    const { targetInfos } = await cdp.send("Target.getTargets");
    return targetInfos.filter(info => info.type === "shared_worker" && info.url.startsWith(new URL(server.url).origin))
      .map(info => info.targetId).toSorted();
  }
  const initialWorkers = await sharedWorkers();
  assert.ok(initialWorkers.length > 0, "Chromium must expose a real shared worker");
  assert.equal(await provider.evaluate(() => (globalThis as LiveGlobal).provider.incompatible()), "refused");
  await observer.evaluate(intent => (globalThis as LiveGlobal).observer.enqueue(intent), first);
  await provider.evaluate(() => (globalThis as LiveGlobal).provider.entered());
  assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [first.noteId])).rows,
    [{ title: first.title, revision: 2 }]);
  assert.equal(await observer.evaluate(() => (globalThis as LiveGlobal).observer.head()), first.requestId);
  const bSession = owner.rotateSession("owner");
  assert.deepEqual(await provider.evaluate(session => (globalThis as LiveGlobal).provider.publish(session), bSession),
    { first: "unknown", reconciled: "committed" });
  assert.equal(await provider.evaluate(() => (globalThis as LiveGlobal).provider.readCurrentCredentials()), true);
  assert.equal((await fetch(new URL("/credentials", owner.api), { headers: { Authorization: "Bearer " + owner.session } })).status, 403);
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
  await cdp.detach();
  await observer.evaluate(() => (globalThis as LiveGlobal).observer.close());
  await observer.close();
  assert.equal(await provider.evaluate(() => (globalThis as LiveGlobal).provider.close()), true);
  await provider.close();
  assert.deepEqual(resources.pageErrors, []);
  await flowEvidence(t, "connected-browser-live-sync", {
    sharedWorkerTargetIds: initialWorkers, sameWorkerAcrossPublicationAndRetry: true, nativeWorkerRetry: true,
    twoTabs: true, oneConnectedProvider: true, ownerEffects: 2, ownerReceipts: 2,
    heldASettledAfterPublication: true, oldCredentialsRefused: true, incompatibleRefused: true,
    scope: "cooperative browser TEST Host with a real PostgreSQL receiver and PowerSync SharedWorker",
  });
}
