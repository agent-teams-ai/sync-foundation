import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { PowerSyncDatabase, Schema } from "@powersync/node";
import { assemblyFor, declareModule, implement } from "@get-modular/assembly";
import { required } from "@get-modular/core";
import { PowerSyncConnectorContract, createRoutedPowerSyncGroup } from "@agent-teams/sync-foundation/get-modular";
import type { SyncCapabilities } from "@agent-teams/sync-foundation/get-modular";
import {
  createPowerSyncCommandRoute, createRoutedPowerSyncUploader, UnsupportedCommandTransactionError,
} from "@agent-teams/sync-foundation/powersync";
import { createNoteAuthoritySubmission, createNotesTables, uploadOptions } from "./notes.ts";
import { createNotesClient } from "./notes-client.ts";
import { createTemplateTables, templateUploadOptions } from "./templates-sync.ts";
import { createTemplateAuthoring } from "./templates-client.ts";
import { createTemplateOwner, initializeTemplateOwner } from "./templates-owner.ts";
import { serviceFixture } from "./reference-flows.test-support.ts";
import { eventually, flowEvidence } from "./replication.test-support.ts";

const mixedHost = implement<SyncCapabilities>()(declareModule({
  moduleId: "fixture/mixed-queue",
  implementationId: "fixture/mixed-queue-sqlite",
  owner: { authority: "sync-qualification", path: ["mixed-queue"] },
  provides: [],
  slots: [PowerSyncConnectorContract.slot("connector", required())],
}), async (deps) => ({ instance: deps.connector, capabilities: {} }));

async function openMixedClient(filename: string) {
  const database = new PowerSyncDatabase({
    schema: new Schema({ ...createNotesTables(), ...createTemplateTables() }),
    database: { dbFilename: filename, implementation: { type: "better-sqlite3" } },
  });
  await database.init();
  return database;
}

async function queueEntries(database: PowerSyncDatabase) {
  return (await database.getCrudBatch(8))?.crud.map((entry) => entry.toJSON()) ?? [];
}

await test("one native FIFO routes distinct owner commands after reopen and lost outcomes", { timeout: 300_000 }, async (t) => {
  const { pool, authority, transport } = await serviceFixture(t);
  const root = await mkdtemp(join(tmpdir(), "sync-mixed-queue-"));
  const clientPath = join(root, "client.sqlite");
  const templateOwner = new DatabaseSync(join(root, "template-owner.sqlite"));
  let database = await openMixedClient(clientPath);
  let authoring = createTemplateAuthoring(database, randomUUID);
  const access = authority.readAccess(authority.session).access;
  let noteAuthoring = createNotesClient(database, access, { otherCommandTables: ["template_intents"] });
  try {
    initializeTemplateOwner(templateOwner);
    const firstNote = { noteId: randomUUID(), expectedRevision: 1, title: "first" };
    const lastNote = { noteId: randomUUID(), expectedRevision: 1, title: "last" };
    for (const note of [firstNote, lastNote]) {
      await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'before', 1)", [note.noteId]);
    }
    await database.connect(transport);
    await eventually(async () => (await database.getAll(
      "SELECT id FROM notes WHERE id IN (?, ?) AND revision = 1", [firstNote.noteId, lastNote.noteId])).length === 2,
    "real mixed client projection");
    await database.disconnect();
    // The foreign feature is at the actual FIFO head during Notes admission.
    assert.equal((await authoring.saveName("first template", 0)).kind, "saved");
    const middle = await authoring.createFromDraft(1);
    assert.equal(middle.kind, "admitted");
    const intents = [];
    for (const note of [firstNote, lastNote]) {
      assert.deepEqual(await noteAuthoring.saveDraft({ noteId: note.noteId, title: note.title, expectedDraftRevision: 0 }),
        { kind: "saved", revision: 1 });
      const result = await noteAuthoring.submitDraft({ noteId: note.noteId, draftRevision: 1 });
      assert.equal(result.kind, "admitted");
      intents.push({ ...note, requestId: result.requestId });
    }
    const [first, last] = intents;
    assert.ok(first !== undefined && last !== undefined);
    const original = await queueEntries(database);
    assert.equal(original.length, 3);
    await noteAuthoring.close();
    await authoring.close();
    await database.close();
    database = await openMixedClient(clientPath);
    authoring = createTemplateAuthoring(database, randomUUID);
    noteAuthoring = createNotesClient(database, access, { otherCommandTables: ["template_intents"] });
    assert.deepEqual(await queueEntries(database), original);
    const retained = await noteAuthoring.read(first.noteId);
    assert.equal(retained.kind, "available");
    assert.equal(retained.value.submission?.requestId, first.requestId);

    const submitNote = createNoteAuthoritySubmission(authority.api, authority.session);
    const submitTemplate = createTemplateOwner(templateOwner);
    let lostNote = false;
    let lostTemplate = false;
    const notes = createPowerSyncCommandRoute(uploadOptions(async (intent) => {
      const receipt = await submitNote(intent);
      if (!lostNote) { lostNote = true; throw new Error("TEST note response lost after owner commit"); }
      return receipt;
    }));
    const templates = createPowerSyncCommandRoute(templateUploadOptions(async (command) => {
      const receipt = await submitTemplate(command);
      if (!lostTemplate) { lostTemplate = true; throw new Error("TEST template response lost after owner commit"); }
      return receipt;
    }));
    assert.throws(() => createRoutedPowerSyncUploader([]), /at least one/u);
    assert.throws(() => createRoutedPowerSyncUploader([notes, notes]), /unique/u);
    await assert.rejects(() => createRoutedPowerSyncUploader([notes])(database), (error: unknown) =>
      error instanceof UnsupportedCommandTransactionError && error.reason === "table");
    assert.equal(authority.attempts.size, 0);
    assert.equal(templateOwner.prepare("SELECT count(*) AS count FROM applied").get()?.count, 0);
    assert.deepEqual(await queueEntries(database), original);

    const selected = await assemblyFor<SyncCapabilities>().prepare({
      profileId: "fixture/mixed-queue",
      modules: [createRoutedPowerSyncGroup({ routes: [notes, templates], fetchCredentials: () => transport.fetchCredentials() }), mixedHost],
      roots: { mixed: mixedHost },
    });
    assert.equal(selected.status, "prepared");
    const outcome = await selected.prepared.run({ signal: new AbortController().signal });
    assert.equal(outcome.status, "succeeded");
    const connector = outcome.roots.mixed;
    await assert.rejects(() => connector.uploadData(database), /TEST template response lost/u);
    assert.deepEqual(await queueEntries(database), original);
    assert.deepEqual(await authoring.readCreation(middle.requestId), { kind: "known", state: "pending-or-unknown" });
    assert.equal(templateOwner.prepare("SELECT count(*) AS count FROM applied").get()?.count, 1);
    assert.equal(authority.attempts.size, 0);
    await connector.uploadData(database);
    assert.deepEqual(await authoring.readCreation(middle.requestId), { kind: "known", state: "created" });
    assert.deepEqual(await queueEntries(database), original.slice(1));
    await assert.rejects(() => connector.uploadData(database), /TEST note response lost/u);
    assert.deepEqual(await queueEntries(database), original.slice(1));
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [first.noteId])).rows,
      [{ title: "first", revision: 2 }]);
    assert.equal(authority.attempts.has(last.requestId), false);
    await connector.uploadData(database);
    assert.deepEqual(await queueEntries(database), original.slice(2));
    await connector.uploadData(database);
    await connector.uploadData(database);
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [last.noteId])).rows,
      [{ title: "last", revision: 2 }]);
    assert.equal(authority.attempts.get(first.requestId), 2);
    assert.equal(authority.attempts.get(last.requestId), 1);
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = ANY($1::uuid[])", [[first.requestId, last.requestId]])).rowCount, 2);
    assert.equal(templateOwner.prepare("SELECT count(*) AS count FROM templates").get()?.count, 1);
    assert.equal(templateOwner.prepare("SELECT count(*) AS count FROM applied").get()?.count, 1);
    assert.deepEqual(await database.getAll("SELECT id FROM receipts WHERE status = 'committed' ORDER BY id"),
      [first.requestId, last.requestId].toSorted().map((id) => ({ id })));
    await flowEvidence(t, "mixed-owner-fifo", { notes: 2, templates: 1, retainedAfterLostResponse: true, queueEmpty: true, featureOwnedAdmission: true, foreignHeadAllowed: true });
  } finally {
    await noteAuthoring.close();
    await authoring.close();
    await database.close();
    templateOwner.close();
    await rm(root, { recursive: true, force: true });
  }
});
