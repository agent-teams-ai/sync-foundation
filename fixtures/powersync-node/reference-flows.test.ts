import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { enqueue } from "./notes.ts";
import { eventually, flowEvidence } from "./replication.test-support.ts";
import { observeRevision, queuedEntries, queueIds, serviceFixture } from "./reference-flows.test-support.ts";
import type { ServiceDevice } from "./reference-flows.test-support.ts";

async function saveOffline(device: ServiceDevice, noteId: string, title: string) {
  assert.deepEqual(await device.notes.saveDraft({ noteId, title, expectedDraftRevision: 0 }), { kind: "saved", revision: 1 });
  const result = await device.notes.submitDraft({ noteId, draftRevision: 1 });
  assert.equal(result.kind, "admitted");
  assert.deepEqual(await queueIds(device), [result.requestId]);
  return { requestId: result.requestId, title };
}

await test("independent offline editors converge with one conflict and one committed lost-ACK effect", { timeout: 300_000 }, async (t) => {
  const fixture = await serviceFixture(t);
  const { pool, authority, transport } = fixture;
  authority.loseNextAcknowledgement();
  const noteId = randomUUID();
  await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'shared original', 1)", [noteId]);
  const a = await fixture.device("editor-a");
  const b = await fixture.device("editor-b");
  const observer = await fixture.device("observer");
  await Promise.all([a, b, observer].map(async (device) => {
    await device.database.connect(transport);
    await observeRevision(device, noteId, 1, "shared original");
  }));
  await Promise.all([a.database.disconnect(), b.database.disconnect()]);
  const first = await saveOffline(a, noteId, "editor A");
  const second = await saveOffline(b, noteId, "editor B");
  assert.notEqual(first.requestId, second.requestId);
  assert.equal(authority.attempts.size, 0, "offline edits have no owner effect");
  const started = performance.now();
  await Promise.all([a.database.connect(transport), b.database.connect(transport)]);
  await eventually(async () => (await a.database.getNextCrudTransaction()) === null &&
    (await b.database.getNextCrudTransaction()) === null, "both immutable queues settled");
  const rows = (await pool.query<{ request_id: string; status: string }>(
    "SELECT request_id, status FROM command_receipts WHERE actor = 'fixture-owner' AND request_id = ANY($1::uuid[])",
    [[first.requestId, second.requestId]])).rows;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.status).toSorted(), ["committed", "conflict"]);
  const winner = rows.some((row) => row.request_id === first.requestId && row.status === "committed") ? first : second;
  const loser = winner === first ? second : first;
  const loserDevice = winner === first ? b : a;
  assert.ok((authority.attempts.get(winner.requestId) ?? 0) >= 2, "committed lost ACK was retried under the original identity");
  const conflict = await loserDevice.notes.read(noteId);
  assert.equal(conflict.kind, "available");
  assert.equal(conflict.value.submission?.state, "conflict");
  assert.equal(conflict.value.submission.requestId, loser.requestId);
  assert.equal(conflict.value.draft?.title, loser.title);
  assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows,
    [{ title: winner.title, revision: 2 }]);
  await Promise.all([a, b, observer].map((device) => observeRevision(device, noteId, 2, winner.title)));
  await flowEvidence(t, "multi-replica-offline-conflict", {
    noteId, winner: winner.requestId, loser: loser.requestId, revision: 2, replicas: 3, receipts: rows,
    elapsedMs: Math.round(performance.now() - started),
  });
});

await test("bounded offline burst survives cold reopen and drains with no ninth owner effect", { timeout: 300_000 }, async (t) => {
  const { pool, authority, transport, device } = await serviceFixture(t);
  authority.loseNextAcknowledgement();
  const original = Array.from({ length: 9 }, (_, index) => ({
    requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "offline burst " + String(index),
  }));
  const admitted = original.slice(0, 8);
  const excess = original[8];
  assert.ok(excess !== undefined);
  for (const item of original) {
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'burst original', 1)", [item.noteId]);
  }
  const writer = await device("burst");
  for (const item of admitted) { await enqueue(writer.database, item); }
  const expected = admitted.map((item) => item.requestId);
  assert.deepEqual(await queueIds(writer), expected);
  const originalEntries = await queuedEntries(writer);
  assert.equal(originalEntries.length, 8);
  for (const [index, item] of admitted.entries()) {
    const entry = originalEntries[index];
    assert.ok(entry !== undefined);
    assert.equal(entry.id, item.requestId);
    assert.equal(entry.table, "command_intents");
    assert.ok(entry.opData, "queued command must contain its original payload");
    assert.equal(entry.opData.note_id, item.noteId);
    assert.equal(entry.opData.expected_revision, item.expectedRevision);
    assert.equal(entry.opData.title, item.title);
  }
  await assert.rejects(enqueue(writer.database, excess), /queue is full/u);
  assert.deepEqual(await queuedEntries(writer), originalEntries);
  await writer.close();
  const reopened = await device("burst");
  assert.deepEqual(await queuedEntries(reopened), originalEntries);
  assert.equal((await reopened.database.getUploadQueueStats()).count, 8);
  assert.equal(authority.attempts.size, 0);
  const observer = await device("burst-observer");
  await observer.database.connect(transport);
  await observeRevision(observer, excess.noteId, 1, "burst original");
  const started = performance.now();
  await reopened.database.connect(transport);
  await eventually(async () => (await reopened.database.getNextCrudTransaction()) === null, "eight original commands drained");
  const receipts = (await pool.query<{ request_id: string; status: string }>(
    "SELECT request_id, status FROM command_receipts WHERE actor = 'fixture-owner' AND request_id = ANY($1::uuid[])",
    [original.map((item) => item.requestId)])).rows;
  assert.deepEqual(receipts.map((row) => row.request_id).toSorted(), expected.toSorted());
  assert.ok(receipts.every((row) => row.status === "committed"));
  assert.equal(authority.attempts.has(excess.requestId), false);
  assert.ok(admitted.some((item) => (authority.attempts.get(item.requestId) ?? 0) >= 2));
  for (const item of admitted) {
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [item.noteId])).rows,
      [{ title: item.title, revision: 2 }]);
    await Promise.all([reopened, observer].map((replica) => observeRevision(replica, item.noteId, 2, item.title)));
  }
  assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [excess.noteId])).rows,
    [{ title: "burst original", revision: 1 }]);
  await flowEvidence(t, "offline-bounded-burst", { admitted: expected, refused: excess.requestId,
    receipts: receipts.length, queueAfterDrain: 0, preservedOriginalEntries: originalEntries.length, replicas: 2, elapsedMs: Math.round(performance.now() - started) });
});
