import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { PowerSyncDatabase, Schema, Table, column } from "@powersync/node";
import { createPowerSyncUploader } from "@agent-teams/sync-foundation/powersync";
import { enqueue, openClient, uploadOne } from "./client.ts";
import { maximumPendingCommands, maximumTitleLength, uploadOptions } from "./notes.ts";
import type { RenameIntent } from "./notes.ts";

function boundedIntent(): RenameIntent {
  return { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "bounded" };
}

await test("finite admission retains native command bytes under duplicate resource refusal and saturation", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-capacity-"));
  const filename = join(root, "client.sqlite");
  let db = await openClient(filename);
  const admitted: RenameIntent[] = [];
  try {
    await assert.rejects(enqueue(db, { ...boundedIntent(), title: "x".repeat(maximumTitleLength + 1) }), /admitted command shape/);
    assert.equal((await db.getUploadQueueStats()).count, 0);
    const first = { ...boundedIntent(), noteId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" };
    await enqueue(db, first);
    admitted.push(first);
    const original = await db.getCrudBatch(maximumPendingCommands);
    assert.ok(original !== null);
    await assert.rejects(enqueue(db, { ...first, requestId: randomUUID(), title: "changed pending draft" }), /pending immutable command/);
    await assert.rejects(enqueue(db, { ...first, requestId: randomUUID(), noteId: first.noteId.toUpperCase() }), /pending immutable command/);
    assert.equal((await db.getUploadQueueStats()).count, 1);
    assert.deepEqual((await db.getCrudBatch(maximumPendingCommands))?.crud, original.crud);
    const uppercase = { ...boundedIntent(), noteId: "BBBBBBBB-CCCC-4DDD-8EEE-FFFFFFFFFFFF" };
    await enqueue(db, uppercase);
    admitted.push(uppercase);
    const withUppercase = await db.getCrudBatch(maximumPendingCommands);
    assert.ok(withUppercase !== null);
    await assert.rejects(enqueue(db, { ...uppercase, requestId: randomUUID(), noteId: uppercase.noteId.toLowerCase() }), /pending immutable command/);
    assert.equal((await db.getUploadQueueStats()).count, 2);
    assert.deepEqual((await db.getCrudBatch(maximumPendingCommands))?.crud, withUppercase.crud);
    for (let index = admitted.length; index < maximumPendingCommands - 1; index += 1) {
      const intent = boundedIntent();
      await enqueue(db, intent);
      admitted.push(intent);
    }
    const contenders = [boundedIntent(), boundedIntent()];
    const results = await Promise.allSettled(contenders.map((intent) => enqueue(db, intent)));
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(results.filter((result) => result.status === "rejected").length, 1);
    for (const [index, result] of results.entries()) {
      const intent = contenders[index];
      assert.ok(intent !== undefined);
      if (result.status === "fulfilled") { admitted.push(intent); }
    }
    assert.equal((await db.getUploadQueueStats()).count, maximumPendingCommands);
    const before = await db.getCrudBatch(maximumPendingCommands);
    assert.ok(before !== null);
    for (const entry of before.crud) { assert.equal(entry.opData?.schema_version, 1); }
    await assert.rejects(enqueue(db, boundedIntent()), /queue is full/);
    assert.deepEqual((await db.getCrudBatch(maximumPendingCommands))?.crud, before.crud);
    await db.close();
    db = await openClient(filename);
    assert.equal((await db.getUploadQueueStats()).count, maximumPendingCommands);
    assert.deepEqual((await db.getCrudBatch(maximumPendingCommands))?.crud, before.crud);
    for (const expected of admitted) {
      await uploadOne(db, async (actual) => { assert.deepEqual(actual, expected); return "committed"; });
    }
    assert.equal((await db.getUploadQueueStats()).count, 0);
    assert.equal(await db.getNextCrudTransaction(), null);
    const next = { ...first, requestId: randomUUID(), expectedRevision: 2, title: "later edit after completion" };
    await enqueue(db, next);
    await uploadOne(db, async (actual) => { assert.deepEqual(actual, next); return "committed"; });
    assert.equal((await db.getUploadQueueStats()).count, 0, "saturation does not block drain or later admission");
  } finally {
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("unknown schema or invalid persisted revision retains draft and receipt custody after reopen", async () => {
  for (const invalid of [
    { schemaVersion: 2, expectedRevision: 1, error: /Unsupported command schema version/ },
    { schemaVersion: 1, expectedRevision: 0, error: /Invalid command payload/ },
    { schemaVersion: 1, expectedRevision: -1, error: /Invalid command payload/ },
  ]) {
    const root = await mkdtemp(join(tmpdir(), "sync-version-"));
    const filename = join(root, "client.sqlite");
    let db = await openClient(filename);
    const intent = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: invalid.expectedRevision, title: "retained saved draft" };
    try {
      await db.writeTransaction(async (tx) => {
        await tx.execute("INSERT INTO command_intents (id, schema_version, note_id, expected_revision, title) VALUES (?, ?, ?, ?, ?)",
          [intent.requestId, invalid.schemaVersion, intent.noteId, intent.expectedRevision, intent.title]);
      });
      const before = await db.getNextCrudTransaction();
      assert.ok(before !== null);
      await db.close();
      db = await openClient(filename);
      await assert.rejects(uploadOne(db, async () => { assert.fail("Malformed persisted command must not reach authority"); }), invalid.error);
      const retained = await db.getNextCrudTransaction();
      assert.deepEqual(retained?.crud, before.crud);
      assert.equal(retained.crud[0]?.opData?.title, intent.title);
      assert.equal((await db.getUploadQueueStats()).count, 1);
      assert.deepEqual(await db.getAll("SELECT id FROM receipts"), []);
    } finally {
      await db.close();
      await rm(root, { recursive: true, force: true });
    }
  }
});

await test("the known unversioned command survives opening with the versioned schema", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-legacy-"));
  const filename = join(root, "client.sqlite");
  const legacy = new PowerSyncDatabase({
    schema: new Schema({
      notes: new Table({ title: column.text, revision: column.integer }),
      command_intents: Table.createInsertOnly({ note_id: column.text, expected_revision: column.integer, title: column.text }),
      receipts: Table.createLocalOnly({ status: column.text, conflict_title: column.text }),
    }),
    database: { dbFilename: filename, implementation: { type: "better-sqlite3" } },
  });
  const intent = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "legacy saved draft" };
  try {
    await legacy.init();
    await legacy.writeTransaction(async (tx) => {
      await tx.execute("INSERT INTO command_intents (id, note_id, expected_revision, title) VALUES (?, ?, ?, ?)",
        [intent.requestId, intent.noteId, intent.expectedRevision, intent.title]);
    });
    const saved = await legacy.getNextCrudTransaction();
    assert.ok(saved !== null && saved.crud[0]?.opData !== undefined);
    assert.equal("schema_version" in saved.crud[0].opData, false);
  } finally {
    await legacy.close();
  }
  const db = await openClient(filename);
  try {
    await uploadOne(db, async (actual) => { assert.deepEqual(actual, intent); return "committed"; });
    assert.deepEqual(await db.getAll("SELECT id, status FROM receipts"), [{ id: intent.requestId, status: "committed" }]);
    const nullable = { ...intent, requestId: randomUUID() };
    await db.writeTransaction(async (tx) => {
      await tx.execute("INSERT INTO command_intents (id, schema_version, note_id, expected_revision, title) VALUES (?, NULL, ?, ?, ?)",
        [nullable.requestId, nullable.noteId, nullable.expectedRevision, nullable.title]);
    });
    await uploadOne(db, async (actual) => { assert.deepEqual(actual, nullable); return "committed"; });
    assert.equal(await db.getNextCrudTransaction(), null);
  } finally {
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("durable receipt before native completion recovers once across both SQLite reopenings", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-receipt-"));
  const filename = join(root, "client.sqlite");
  const ownerFilename = join(root, "authority.sqlite");
  let db = await openClient(filename);
  let owner = new DatabaseSync(ownerFilename);
  owner.exec("CREATE TABLE note (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL); CREATE TABLE applied (id TEXT PRIMARY KEY);");
  const intent = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "exactly one authority mutation" };
  owner.prepare("INSERT INTO note VALUES (?, 'before', 1)").run(intent.noteId);
  const submit = async (actual: RenameIntent): Promise<"committed"> => {
    assert.deepEqual(actual, intent);
    owner.exec("BEGIN");
    try {
      const reserved = owner.prepare("INSERT OR IGNORE INTO applied (id) VALUES (?)").run(actual.requestId);
      if (reserved.changes === 1) {
        owner.prepare("UPDATE note SET title = ?, revision = revision + 1 WHERE id = ?").run(actual.title, actual.noteId);
      }
      owner.exec("COMMIT");
      return "committed";
    } catch (error) {
      owner.exec("ROLLBACK");
      throw error;
    }
  };
  try {
    await enqueue(db, intent);
    const options = uploadOptions(submit);
    const interrupted = createPowerSyncUploader({
      ...options,
      async persistReceipt(database, command, status) {
        await options.persistReceipt(database, command, status);
        throw new Error("Interrupted after durable receipt, before native complete");
      },
    });
    await assert.rejects(interrupted(db), /Interrupted after durable receipt/);
    assert.deepEqual(await db.getAll("SELECT id, status FROM receipts"), [{ id: intent.requestId, status: "committed" }]);
    assert.equal((await db.getUploadQueueStats()).count, 1);
    await db.close();
    owner.close();
    db = await openClient(filename);
    owner = new DatabaseSync(ownerFilename);
    assert.deepEqual(await db.getAll("SELECT id, status FROM receipts"), [{ id: intent.requestId, status: "committed" }]);
    assert.equal((await db.getNextCrudTransaction())?.crud[0]?.id, intent.requestId);
    await uploadOne(db, submit);
    assert.equal(owner.prepare("SELECT COUNT(*) AS count FROM applied").get()?.count, 1);
    assert.deepEqual({ ...owner.prepare("SELECT title, revision FROM note WHERE id = ?").get(intent.noteId) }, { title: intent.title, revision: 2 });
    assert.deepEqual(await db.getAll("SELECT id, status FROM receipts"), [{ id: intent.requestId, status: "committed" }]);
    assert.equal(await db.getNextCrudTransaction(), null);
  } finally {
    await db.close();
    owner.close();
    await rm(root, { recursive: true, force: true });
  }
});
