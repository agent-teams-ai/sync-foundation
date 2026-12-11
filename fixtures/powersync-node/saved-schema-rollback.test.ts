import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openClient } from "./client.ts";
import { createNotesClient } from "./notes-client.ts";
import { serviceFixture } from "./reference-flows.test-support.ts";
import { eventually, flowEvidence } from "./replication.test-support.ts";
import type { CommonPowerSyncDatabase } from "@powersync/common";

async function originalBytes(database: CommonPowerSyncDatabase) {
  const transaction = await database.getNextCrudTransaction();
  assert.ok(transaction !== null);
  return transaction.crud.map((entry) => entry.toJSON());
}

await test("real saved schema upgrade and rollback retain an admitted original and newer v2 draft", { timeout: 120_000 }, async (t) => {
  const { pool, authority, transport } = await serviceFixture(t);
  const directory = await mkdtemp(join(tmpdir(), "sync-schema-rollback-"));
  const filename = join(directory, "client.sqlite");
  const noteId = randomUUID();
  const access = authority.readAccess(authority.session).access;
  let database = await openClient(filename, 1);
  let notes = createNotesClient(database, access, { version: 1 });
  try {
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'migration base', 1)", [noteId]);
    await database.connect(transport);
    await eventually(async () => (await database.getAll("SELECT id FROM notes WHERE id = ? AND revision = 1", [noteId])).length === 1,
      "actual v1 projection");
    await database.disconnect();
    assert.deepEqual(await notes.saveDraft({ noteId, title: "admitted in v1", expectedDraftRevision: 0 }), { kind: "saved", revision: 1 });
    const admitted = await notes.submitDraft({ noteId, draftRevision: 1 });
    assert.equal(admitted.kind, "admitted");
    const original = await originalBytes(database);
    await notes.close();
    await database.close();

    database = await openClient(filename, 2);
    notes = createNotesClient(database, access, { version: 2 });
    assert.deepEqual(await originalBytes(database), original);
    assert.deepEqual(await notes.saveDraft({ noteId, title: "newer v2 draft", expectedDraftRevision: 1 }), { kind: "saved", revision: 2 });
    // Exercise a real v2-only saved field; no replacement of the v1 command.
    await database.execute("UPDATE note_drafts SET annotation = ? WHERE id = ?", ["v2 retained annotation", noteId]);
    await notes.close();
    await database.close();

    database = await openClient(filename, 1);
    notes = createNotesClient(database, access, { version: 1 });
    assert.deepEqual(await originalBytes(database), original);
    const rolledBack = await notes.read(noteId);
    assert.equal(rolledBack.kind, "available");
    assert.equal(rolledBack.value.reason?.code, "notes.unsupported-version");
    assert.equal(rolledBack.value.draft?.title, "newer v2 draft");
    assert.deepEqual(await notes.saveDraft({ noteId, title: "must not overwrite", expectedDraftRevision: 2 }),
      { kind: "refused", reason: { code: "notes.unsupported-version" } });
    assert.deepEqual(await notes.submitDraft({ noteId, draftRevision: 2 }),
      { kind: "refused", reason: { code: "notes.unsupported-version" } });
    const exported = await notes.exportDraft(noteId);
    assert.equal(exported.kind, "exported");
    assert.match(exported.text, /"complete": false/u);
    await transport.uploadData(database);
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.equal(authority.attempts.get(admitted.requestId), 1);
    await notes.close();
    await database.close();

    database = await openClient(filename, 2);
    notes = createNotesClient(database, access, { version: 2 });
    await database.connect(transport);
    await eventually(async () => (await database.getAll("SELECT id FROM notes WHERE id = ? AND revision = 2", [noteId])).length === 1,
      "actual accepted projection after re-upgrade");
    const recovered = await notes.read(noteId);
    assert.equal(recovered.kind, "available");
    assert.deepEqual(recovered.value.draft, { title: "newer v2 draft", revision: 2, baseRevision: 1, annotation: "v2 retained annotation" });
    assert.equal(recovered.value.submission?.requestId, admitted.requestId);
    assert.equal(recovered.value.submission?.state, "committed");
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows,
      [{ title: "admitted in v1", revision: 2 }]);
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = $1", [admitted.requestId])).rowCount, 1);
    await flowEvidence(t, "saved-schema-rollback", {
      actualNativeVersions: [1, 2, 1, 2], originalBytesPreserved: true,
      incompatibleDraftWriteRefused: true, incompleteExportMarked: true,
      v2OnlyFieldPreserved: true, newerDraftPreserved: true, ownerEffects: 1, ownerReceipts: 1,
    });
  } finally { await notes.close(); await database.close(); await rm(directory, { recursive: true, force: true }); }
});
