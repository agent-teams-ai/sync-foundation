import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Pool } from "pg";
import { startAuthority } from "./authority.ts";
import type { NotesAuthorityTestHandle } from "./authority.composition-contracts.ts";
import { openClient } from "./client.ts";
import { connector, enqueue } from "./notes.ts";
import { compose, directRead, directSend, endpoint, observe, pgStorage, samples, startSync, stats } from "./topology-spike.test-support.ts";
import { flowEvidence } from "./replication.test-support.ts";

type Device = Awaited<ReturnType<typeof openClient>>;

async function seed(pool: Pool) {
  const id = randomUUID();
  await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'initial', 1)", [id]);
  return id;
}

async function directProfile(pool: Pool, key: Uint8Array) {
  let owner = await startAuthority(pool, endpoint, key);
  const noteId = await seed(pool);
  const command = { requestId: randomUUID(), noteId, expectedRevision: 1, title: "lost acknowledgement" };
  try {
    await assert.rejects(directSend(owner, command));
    assert.deepEqual(await directRead(owner, noteId), { title: command.title, revision: 2 });
    await owner.close();
    await assert.rejects(directRead(owner, noteId), "direct client cannot read during actual Host outage");
    owner = await startAuthority(pool, endpoint, key);
    // New fixture session for the same principal, original command identity.
    await assert.rejects(directSend(owner, command)); // New fixture's intentional lost ACK.
    assert.equal(await directSend(owner, command), "committed");
    assert.deepEqual(await directRead(owner, noteId), { title: command.title, revision: 2 });
    assert.equal(await directRead(owner, noteId, owner.otherSession), null);
    const reads: number[] = [];
    const commits: number[] = [];
    for (let revision = 2; revision < 12; revision++) {
      let started = performance.now();
      assert.ok(await directRead(owner, noteId));
      reads.push(performance.now() - started);
      const title = "direct " + String(revision);
      started = performance.now();
      assert.equal(await directSend(owner, { requestId: randomUUID(), noteId, expectedRevision: revision, title }), "committed");
      assert.deepEqual(await directRead(owner, noteId), { title, revision: revision + 1 });
      commits.push(performance.now() - started);
    }
    assert.equal(await directSend(owner, { requestId: randomUUID(), noteId, expectedRevision: 2, title: "stale" }), "conflict");
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id=$1", [command.requestId])).rowCount, 1);
    return { read: samples(reads), submitToObserved: samples(commits), ownerEffectsExactlyOnce: true,
      hostDownReadUnavailable: true, clientDurableDraftClaim: false, foreignRowAbsent: true };
  } finally { await owner.close(); }
}

async function localRead(db: Device, noteId: string) {
  return db.getOptional<{ title: string; revision: number }>("SELECT title, revision FROM notes WHERE id = ?", [noteId]);
}

async function syncedProfile(pool: Pool, key: Uint8Array, root: string) {
  let owner = await startAuthority(pool, endpoint, key);
  const noteId = await seed(pool);
  const filename = join(root, "client.sqlite");
  let db = await openClient(filename);
  const command = { requestId: randomUUID(), noteId, expectedRevision: 1, title: "lost acknowledgement" };
  try {
    const first = performance.now();
    await db.connect(connector(owner.api, owner.session));
    await observe(async () => (await localRead(db, noteId))?.revision === 1);
    const coldProjectionMs = performance.now() - first;
    await db.disconnect();
    await owner.close();
    assert.deepEqual(await localRead(db, noteId), { title: "initial", revision: 1 });
    await enqueue(db, command);
    const original = await db.getNextCrudTransaction();
    assert.ok(original !== null);
    const bytes = JSON.stringify(original.crud.map(entry => ({ id: entry.id, table: entry.table, op: entry.op, opData: entry.opData })));
    await db.close();
    db = await openClient(filename);
    assert.deepEqual(await localRead(db, noteId), { title: "initial", revision: 1 });
    const reopened = await db.getNextCrudTransaction();
    assert.ok(reopened !== null);
    assert.equal(JSON.stringify(reopened.crud.map(entry => ({ id: entry.id, table: entry.table, op: entry.op, opData: entry.opData }))), bytes);
    owner = await startAuthority(pool, endpoint, key);
    await db.connect(connector(owner.api, owner.session));
    await observe(async () => (await db.getNextCrudTransaction()) === null && (await localRead(db, noteId))?.revision === 2);
    assert.ok((owner.attempts.get(command.requestId) ?? 0) >= 2);
    assert.deepEqual(await localRead(db, noteId), { title: command.title, revision: 2 });
    const reads: number[] = [];
    const commits: number[] = [];
    for (let revision = 2; revision < 12; revision++) {
      let started = performance.now();
      assert.ok(await localRead(db, noteId));
      reads.push(performance.now() - started);
      const title = "sync " + String(revision);
      started = performance.now();
      await enqueue(db, { requestId: randomUUID(), noteId, expectedRevision: revision, title });
      await observe(async () => (await db.getNextCrudTransaction()) === null && (await localRead(db, noteId))?.revision === revision + 1);
      assert.deepEqual(await localRead(db, noteId), { title, revision: revision + 1 });
      commits.push(performance.now() - started);
    }
    const stale = { requestId: randomUUID(), noteId, expectedRevision: 2, title: "stale" };
    await enqueue(db, stale);
    await observe(async () => (await db.getNextCrudTransaction()) === null);
    assert.deepEqual(await db.getAll("SELECT status FROM receipts WHERE id = ?", [stale.requestId]), [{ status: "conflict" }]);
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id=$1", [command.requestId])).rowCount, 1);
    await db.close();
    const files = await readdir(root);
    const sizes = await Promise.all(files.map(async name => (await stat(join(root, name))).size));
    return { read: samples(reads), submitToObserved: samples(commits), coldProjectionMs,
      ownerEffectsExactlyOnce: true, hostDownCachedRead: true, coldReopenOriginalBytes: true,
      clientStoreBytes: sizes.reduce((total, size) => total + size, 0) };
  } finally {
    try { if (!db.closed) { await db.close(); } }
    finally { await owner.close(); }
  }
}

await test("research comparison: actual direct PG owner versus local PG + PowerSync + SQLite", { timeout: 240_000 }, async (t) => {
  const encoded = process.env.PS_CLIENT_AUTH_KEY;
  assert.ok(encoded !== undefined && encoded.length > 0);
  const key = Buffer.from(encoded, "base64url");
  const root = await mkdtemp(join(tmpdir(), "topology-spike-"));
  const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture" });
  t.after(async () => {
    try { await pool.end(); } finally { await rm(root, { recursive: true, force: true }); }
  });
  // This test is run serially AFTER all existing replication tests, before Chromium.
  compose(["stop", "powersync"]);
  try {
    assert.equal(compose(["ps", "--status", "running", "-q", "powersync"]), "");
    const direct = await directProfile(pool, key);
    const directResources = { pg: stats("pg"), storage: await pgStorage(pool) };
    const serviceRestartMs = await startSync();
    const sync = await syncedProfile(pool, key, root);
    const syncResources = { pg: stats("pg"), powersync: stats("powersync"), storage: await pgStorage(pool) };
    await flowEvidence(t, "local-topology-spike", {
      direct, sync, directResources, syncResources, serviceRestartMs,
      limits: ["same loopback PG and owner command semantics", "ten sequential warm samples, 20ms observation poll",
        "container memory/CPU snapshots, not isolated benchmark or native desktop sizing",
        "no OS-wide WAN firewall, all tested endpoints loopback", "no native OS packaging or production IAM claim"],
    });
  } finally {
    // A failed research comparison must not leave the ordinary service stopped.
    await startSync();
  }
});
