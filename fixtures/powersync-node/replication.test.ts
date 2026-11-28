import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";
import { Pool } from "pg";
import { connector, enqueue, openClient } from "./client.ts";
import { startAuthority } from "./authority.ts";

async function eventually(predicate: () => Promise<boolean>, label: string) {
  const end = Date.now() + 90_000;
  while (Date.now() < end) {
    if (await predicate()) { return; }
    await sleep(250);
  }
  throw new Error(`Timed out: ${label}`);
}

await test("offline device reopens, retries lost commit acknowledgement and converges with second replica", { timeout: 300_000 }, async () => {
  const key = process.env.PS_CLIENT_AUTH_KEY;
  assert.ok(key !== undefined && key.length > 0, "Run the isolated service fixture");
  const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture" });
  const root = await mkdtemp(join(tmpdir(), "sync-service-"));
  const authority = await startAuthority(pool, "http://127.0.0.1:8080", Buffer.from(key, "base64url"));
  let a = await openClient(join(root, "a.db"));
  const b = await openClient(join(root, "b.db"));
  const noteId = randomUUID();
  const intent = { requestId: randomUUID(), noteId, expectedRevision: 1, title: "offline edit" };
  const transport = connector(authority.api, authority.session);
  try {
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, $2, $3, 1)", [noteId, "fixture-owner", "original"]);
    for (const expectedRevision of [0, -1]) {
      const malformed = { ...intent, requestId: randomUUID(), expectedRevision };
      const rejected = await fetch(new URL("/rename", authority.api), {
        method: "POST",
        headers: { Authorization: `Bearer ${authority.session}`, "Content-Type": "application/json" },
        body: JSON.stringify(malformed),
      });
      assert.equal(rejected.ok, false, "invalid revision must be rejected before authority mutation");
      assert.equal(authority.attempts.has(malformed.requestId), false, "invalid shape never reaches rename");
      assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = $1", [malformed.requestId])).rowCount, 0);
      assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows, [{ title: "original", revision: 1 }]);
    }
    await b.connect(transport);
    await eventually(async () => (await b.getAll("SELECT id FROM notes WHERE id = ?", [noteId])).length === 1, "initial replica");
    await enqueue(a, intent); // A has not connected to any service.
    await a.close();
    a = await openClient(join(root, "a.db"));
    assert.ok(await a.getNextCrudTransaction(), "the real SQLite queue survives reopen");
    await a.connect(transport);
    await eventually(async () => (await a.getAll("SELECT status FROM receipts WHERE id = ? AND status = 'committed'", [intent.requestId])).length === 1, "durable accepted receipt");
    assert.ok((authority.attempts.get(intent.requestId) ?? 0) >= 2, "lost acknowledgement was retried");
    await eventually(async () => (await a.getNextCrudTransaction()) === null, "queue acknowledgement");
    for (const device of [a, b]) {
      await eventually(async () => (await device.getAll("SELECT id FROM notes WHERE id = ? AND revision = 2 AND title = ?", [noteId, intent.title])).length === 1, "replica convergence");
    }
    const row = (await pool.query<{ revision: number }>("SELECT revision FROM notes WHERE id = $1", [noteId])).rows[0];
    assert.equal(row?.revision, 2, "same request did not apply twice");
    const reused = await fetch(new URL("/rename", authority.api), {
      method: "POST",
      headers: { Authorization: `Bearer ${authority.session}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...intent, title: "different payload under an old request" }),
    });
    assert.equal(reused.status, 409, "same request identity cannot authorize different bytes");
    const stale = { ...intent, requestId: randomUUID(), title: "stale edit" };
    const followingNoteId = randomUUID();
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'independent original', 1)", [followingNoteId]);
    const following = { ...intent, requestId: randomUUID(), noteId: followingNoteId, title: "after terminal conflict" };
    await enqueue(b, stale);
    await enqueue(b, following);
    await eventually(async () => (await b.getAll("SELECT status FROM receipts WHERE id = ? AND status = 'conflict'", [stale.requestId])).length === 1, "stale revision conflict");
    await eventually(async () => (await b.getAll("SELECT status FROM receipts WHERE id = ? AND status = 'committed'", [following.requestId])).length === 1, "independent command after terminal conflict");
    await eventually(async () => (await b.getNextCrudTransaction()) === null, "terminal conflict and following command acknowledgement");
    assert.deepEqual(await b.getAll("SELECT conflict_title FROM receipts WHERE id = ?", [stale.requestId]), [{ conflict_title: stale.title }]);
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows, [{ title: intent.title, revision: 2 }]);
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [followingNoteId])).rows, [{ title: following.title, revision: 2 }]);
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE actor = $1 AND request_id = ANY($2::uuid[])", ["fixture-owner", [intent.requestId, stale.requestId, following.requestId]])).rowCount, 3);

    const revokedId = randomUUID();
    const deletedId = randomUUID();
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'revoked original', 1), ($2, 'fixture-owner', 'deleted original', 1)", [revokedId, deletedId]);
    await eventually(async () => (await a.getAll("SELECT id FROM notes WHERE id IN (?, ?)", [revokedId, deletedId])).length === 2, "offline access snapshot");
    await a.disconnect();
    const revoked = { requestId: randomUUID(), noteId: revokedId, expectedRevision: 1, title: "stale revoked write" };
    const deleted = { requestId: randomUUID(), noteId: deletedId, expectedRevision: 1, title: "stale deleted write" };
    await enqueue(a, revoked);
    await enqueue(a, deleted);
    // Ownership is the fixture's access grant. Change it at the receiver while
    // the old owner is offline; the old local projection grants no authority.
    await pool.query("UPDATE notes SET owner_id = 'fixture-other' WHERE id = $1", [revokedId]);
    await pool.query("DELETE FROM notes WHERE id = $1", [deletedId]);
    await a.connect(transport);
    for (const denied of [revoked, deleted]) {
      await eventually(async () => (await a.getAll("SELECT id FROM receipts WHERE id = ? AND status = 'denied'", [denied.requestId])).length === 1, "revoked/deleted command denied");
    }
    await eventually(async () => (await a.getNextCrudTransaction()) === null, "denied commands settled");
    for (const device of [a, b]) {
      await eventually(async () => (await device.getAll("SELECT id FROM notes WHERE id IN (?, ?)", [revokedId, deletedId])).length === 0, "revoked and deleted projections removed");
    }
    assert.deepEqual((await pool.query("SELECT owner_id, title, revision FROM notes WHERE id = $1", [revokedId])).rows, [{ owner_id: "fixture-other", title: "revoked original", revision: 1 }]);
    assert.equal((await pool.query("SELECT id FROM notes WHERE id = $1", [deletedId])).rowCount, 0, "stale queue cannot resurrect deleted data");
  } finally {
    await Promise.all([a.close(), b.close()]);
    await authority.close();
    await pool.end();
    await rm(root, { recursive: true, force: true });
  }
});
