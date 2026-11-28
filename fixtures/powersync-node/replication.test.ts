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
    const stale = { ...intent, requestId: randomUUID(), title: "stale edit" };
    await enqueue(b, stale);
    await eventually(async () => (await b.getAll("SELECT status FROM receipts WHERE id = ? AND status = 'conflict'", [stale.requestId])).length === 1, "stale revision conflict");
    await eventually(async () => (await b.getNextCrudTransaction()) === null, "terminal conflict acknowledgement");
    assert.deepEqual(await b.getAll("SELECT conflict_title FROM receipts WHERE id = ?", [stale.requestId]), [{ conflict_title: stale.title }]);
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows, [{ title: intent.title, revision: 2 }]);
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE actor = $1", ["fixture-owner"])).rowCount, 2);
  } finally {
    await Promise.all([a.close(), b.close()]);
    await authority.close();
    await pool.end();
    await rm(root, { recursive: true, force: true });
  }
});
