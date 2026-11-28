import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { enqueue, openClient, uploadOne } from "./client.ts";

await test("native PowerSync persists queued intent across reopen and retains unknown outcomes", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-native-"));
  const filename = join(root, "device.db");
  const intent = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "offline" };
  let db = await openClient(filename);
  try {
    await enqueue(db, intent);
    await assert.rejects(uploadOne(db, async (actual) => {
      assert.deepEqual(actual, intent);
      throw new Error("transport lost");
    }), /transport lost/);
    assert.equal((await db.getAll("SELECT * FROM receipts")).length, 0);
    await db.close();
    db = await openClient(filename);
    await uploadOne(db, async (actual) => {
      assert.deepEqual(actual, intent);
      return "committed";
    });
    assert.deepEqual(await db.getAll("SELECT id, status FROM receipts"), [
      { id: intent.requestId, status: "committed" },
    ]);
    assert.equal(await db.getNextCrudTransaction(), null);
  } finally {
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
});
