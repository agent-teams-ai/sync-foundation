import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Pool } from "pg";
import { chromium } from "playwright";
import { createServer } from "vite";
import { startAuthority } from "./authority.ts";
import type { BrowserFixture } from "./browser.ts";

async function eventually(predicate: () => Promise<boolean>, label: string) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (await predicate()) { return; }
    await sleep(250);
  }
  throw new Error("Timed out: " + label);
}

// Browser callbacks must be self-contained when serialized by Playwright.
type BrowserGlobal = typeof globalThis & { readonly syncFixture: BrowserFixture };

await test("Chromium OPFS reopens offline intent; authorized streams isolate owners", { timeout: 300_000 }, async (t) => {
  const key = process.env.PS_CLIENT_AUTH_KEY;
  assert.ok(key !== undefined && key.length > 0, "Run the isolated service fixture");
  const cleanup: (() => Promise<void>)[] = [];
  // Register before acquisition so failed setup and cancellation both release
  // every owned resource; a stalled page evaluation is released by browser.close.
  t.after(async () => {
    const failures: unknown[] = [];
    for (const close of cleanup.toReversed()) {
      try { await close(); } catch (error) { failures.push(error); }
    }
    if (failures.length > 0) { throw new AggregateError(failures, "Browser fixture cleanup failed"); }
  });
  const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture" });
  cleanup.push(() => pool.end());
  const authority = await startAuthority(pool, "http://127.0.0.1:8080", Buffer.from(key, "base64url"));
  cleanup.push(() => authority.close());
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL(".", import.meta.url)),
    optimizeDeps: { exclude: ["@powersync/web"] },
    worker: { format: "es" },
    server: {
      host: "127.0.0.1", port: 4173, strictPort: true,
      proxy: { "/credentials": authority.api, "/rename": authority.api },
    },
  });
  cleanup.push(() => vite.close());
  const browser = await chromium.launch();
  cleanup.push(() => browser.close());
  const owner = await browser.newContext();
  const stranger = await browser.newContext();
  await vite.listen();
  const noteId = randomUUID();
  const hiddenId = randomUUID();
  await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'browser initial', 1), ($2, 'fixture-other', 'other note', 1)", [noteId, hiddenId]);
  const url = "http://127.0.0.1:4173/browser.html";
  let page = await owner.newPage();
  await page.goto(url);
  await page.waitForFunction(() => "syncFixture" in globalThis);
  await page.evaluate(async (session) => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    await fixture.open("owner", session);
    await fixture.connect();
  }, authority.session);
  await eventually(async () => page.evaluate(async (id) =>
    (await (globalThis as BrowserGlobal).syncFixture.notes()).some((note) => note.id === id), noteId), "owner note");
  const ownNotes = await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes());
  assert.ok(!ownNotes.some((note) => note.id === hiddenId));

  await owner.setOffline(true);
  const intent = { requestId: randomUUID(), noteId, expectedRevision: 1, title: "browser offline edit" };
  await page.evaluate(async (command) => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    await fixture.enqueue(command);
    await fixture.close();
  }, intent);
  await page.close();
  // Reload the app shell online, but do not connect the database until its
  // persisted native queue has been observed. This does not claim shell caching.
  await owner.setOffline(false);
  page = await owner.newPage();
  await page.goto(url);
  await page.waitForFunction(() => "syncFixture" in globalThis);
  await page.evaluate((session) => (globalThis as BrowserGlobal).syncFixture.open("owner", session), authority.session);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.pending()), true);
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.connect());
  await eventually(async () => page.evaluate(async (id) =>
    (await (globalThis as BrowserGlobal).syncFixture.receipts()).some((row) => row.id === id && row.status === "committed"), intent.requestId), "browser receipt");
  await eventually(async () => page.evaluate(async (id) =>
    (await (globalThis as BrowserGlobal).syncFixture.notes()).some((note) => note.id === id && note.revision === 2), noteId), "browser convergence");
  await eventually(async () => page.evaluate(async () =>
    !(await (globalThis as BrowserGlobal).syncFixture.pending())), "original browser queue completed");
  assert.ok((authority.attempts.get(intent.requestId) ?? 0) >= 2);

  const otherPage = await stranger.newPage();
  await otherPage.goto(url);
  await otherPage.waitForFunction(() => "syncFixture" in globalThis);
  await otherPage.evaluate(async (session) => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    await fixture.open("other", session);
    await fixture.connect();
  }, authority.otherSession);
  await eventually(async () => otherPage.evaluate(async (id) =>
    (await (globalThis as BrowserGlobal).syncFixture.notes()).some((note) => note.id === id), hiddenId), "other owner's note");
  const otherNotes = await otherPage.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes());
  assert.ok(!otherNotes.some((note) => note.id === noteId));
  const denied = { ...intent, requestId: randomUUID(), expectedRevision: 2, title: "foreign edit" };
  await otherPage.evaluate((command) => (globalThis as BrowserGlobal).syncFixture.enqueue(command), denied);
  await eventually(async () => otherPage.evaluate(async (id) =>
    (await (globalThis as BrowserGlobal).syncFixture.receipts()).some((row) => row.id === id && row.status === "denied"), denied.requestId), "denied foreign write");
  const result = await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId]);
  assert.deepEqual(result.rows, [{ title: intent.title, revision: 2 }]);

  // Switch accounts in the same browser storage partition with pending work.
  // Host-owned account database selection must not rebind the first queue.
  await owner.setOffline(true);
  const retained = { ...intent, requestId: randomUUID(), expectedRevision: 2, title: "owner queue after account switch" };
  await page.evaluate(async (command) => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    await fixture.enqueue(command);
    await fixture.close();
  }, retained);
  t.diagnostic("Account switch: pending owner command persisted and its database closed");
  // A new database loads its worker/WASM assets; app-shell caching is outside
  // this profile. The closed owner's queue remains offline and untouched.
  await owner.setOffline(false);
  await page.evaluate((session) => (globalThis as BrowserGlobal).syncFixture.open("other", session), authority.otherSession);
  t.diagnostic("Account switch: other database opened before connecting its account");
  assert.deepEqual(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes()), []);
  assert.deepEqual(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.receipts()), []);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.pending()), false);
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.connect());
  await eventually(async () => page.evaluate(async (id) =>
    (await (globalThis as BrowserGlobal).syncFixture.notes()).some((note) => note.id === id), hiddenId), "switched account's projection");
  assert.ok(!(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes())).some((note) => note.id === noteId));
  assert.equal(authority.attempts.has(retained.requestId), false, "other account did not upload the owner's queue");
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close());
  await page.evaluate((session) => (globalThis as BrowserGlobal).syncFixture.open("owner", session), authority.session);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.pending()), true);
  assert.ok(!(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes())).some((note) => note.id === hiddenId));
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.connect());
  await eventually(async () => page.evaluate(async (id) =>
    (await (globalThis as BrowserGlobal).syncFixture.receipts()).some((row) => row.id === id && row.status === "committed"), retained.requestId), "retained owner queue applied by original account");
  await eventually(async () => page.evaluate(async (id) =>
    (await (globalThis as BrowserGlobal).syncFixture.notes()).some((note) => note.id === id && note.revision === 3), noteId), "account switch convergence");
  assert.deepEqual((await pool.query("SELECT owner_id, title, revision FROM notes WHERE id = $1", [noteId])).rows,
    [{ owner_id: "fixture-owner", title: retained.title, revision: 3 }]);
  await Promise.all([
    page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close()),
    otherPage.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close()),
  ]);
});
