import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { PowerSyncDatabase, Schema, Table, column } from "@powersync/node";
import { assemblyFor, declareModule, defineContract, entriesOf, implement } from "@get-modular/assembly";
import type { CapabilitiesOf } from "@get-modular/assembly";
import { compileComposition, required } from "@get-modular/core";
import type { PowerSyncBackendConnector } from "@powersync/common";
import {
  PowerSyncConnectorContract, PowerSyncHostContract, prepareSyncUpload, routedPowerSyncEntry,
  UnsupportedCommandTransactionError as GroupUnsupportedCommandTransactionError,
} from "@agent-teams/sync-foundation/get-modular";
import type { SyncCapabilities, SyncHostCapabilities } from "@agent-teams/sync-foundation/get-modular";
import { createPowerSyncCommandRoute, createPowerSyncUploader, UnsupportedCommandTransactionError } from "@agent-teams/sync-foundation/powersync";
import type { RoutedPowerSyncConnectorOptions } from "@agent-teams/sync-foundation/powersync";
import { createTemplateAuthoring } from "./templates-client.ts";
import { createTemplateOwner, initializeTemplateOwner } from "./templates-owner.ts";
import { createTemplateSyncGroup, templateSchema, templateUploadOptions } from "./templates-sync.ts";

const hostDeclaration = declareModule({
  moduleId: "fixture/templates",
  implementationId: "fixture/templates-sqlite",
  owner: { authority: "sync-qualification", path: ["templates"] },
  provides: [],
  slots: [PowerSyncConnectorContract.slot("connector", required())],
});
const host = implement<SyncCapabilities>()(hostDeclaration, async (deps) => ({
  instance: deps.connector,
  capabilities: {},
}));

async function openClient(path: string, schema: Schema = templateSchema): Promise<PowerSyncDatabase> {
  const database = new PowerSyncDatabase({
    schema,
    database: { dbFilename: path, implementation: { type: "better-sqlite3" } },
  });
  await database.init();
  return database;
}

await test("independent template host composes the SDK with real GM and a SQLite authority", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-template-"));
  const authority = new DatabaseSync(join(root, "owner.sqlite"));
  initializeTemplateOwner(authority);
  const database = await openClient(join(root, "client.sqlite"));
  const authoring = createTemplateAuthoring(database, randomUUID);
  try {
    const absent = await assemblyFor<SyncCapabilities>().prepare({
      profileId: "fixture/templates-missing",
      modules: [host],
      roots: { templates: host },
    });
    assert.equal(absent.status, "failed");
    assert.equal(absent.error.code, "assembly.prepare.unresolved-binding");
    assert.deepEqual(await authoring.readDraft(), { kind: "available", draft: null, creation: null });
    assert.deepEqual(await authoring.saveName("new template", 0),
      { kind: "saved", draft: { name: "new template", revision: 1 } });
    const admission = await authoring.createFromDraft(1);
    assert.equal(admission.kind, "admitted");
    const group = createTemplateSyncGroup(createTemplateOwner(authority));
    const nextContract = defineContract<PowerSyncBackendConnector>()({
      id: "sync-foundation/powersync-connector", revision: 2,
    });
    const incompatibleHost = implement<CapabilitiesOf<typeof nextContract>>()(declareModule({
      moduleId: "fixture/templates", implementationId: "fixture/templates-next",
      owner: { authority: "sync-qualification", path: ["templates"] },
      provides: [], slots: [nextContract.slot("connector", required())],
    }), async (deps) => ({ instance: deps.connector, capabilities: {} }));
    // Typed Assembly rejects these revision maps; qualify the runtime boundary
    // with their genuine public declarations.
    const declarations = entriesOf([group, incompatibleHost]).map(({ declaration }) => declaration);
    const provider = entriesOf([group])[0];
    assert.ok(provider !== undefined);
    const incompatible = await compileComposition({
      declarations,
      profile: {
        kind: "get-modular.composition-profile", schemaVersion: 1,
        profileId: "fixture/templates-incompatible", roots: [hostDeclaration.moduleId],
        selections: declarations.map(({ moduleId, implementationId }) => ({ moduleId, implementationId })),
        bindings: [{ consumerImplementationId: incompatibleHost.declaration.implementationId,
          slotId: "connector", providerImplementationIds: [provider.declaration.implementationId] }],
      },
    });
    assert.equal(incompatible.ok, false);
    assert.deepEqual(incompatible.diagnostics.map(({ code }) => code), ["binding.compatibility-mismatch"]);
    const selected = await assemblyFor<SyncCapabilities>().prepare({
      profileId: "fixture/templates",
      modules: [group, host],
      roots: { templates: host },
    });
    assert.equal(selected.status, "prepared");
    const outcome = await selected.prepared.run({ signal: new AbortController().signal });
    assert.equal(outcome.status, "succeeded");
    await outcome.roots.templates.uploadData(database);
    assert.deepEqual(authority.prepare("SELECT label FROM templates").all().map((row) => row.label), ["new template"]);
    assert.deepEqual(await authoring.readCreation(admission.requestId), { kind: "known", state: "created" });
    assert.equal(await database.getNextCrudTransaction(), null);
  } finally {
    await authoring.close();
    await database.close();
    authority.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("one declared-input GM preparation isolates two native owner and FIFO runs", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-input-runs-"));
  const ownerA = new DatabaseSync(join(root, "owner-a.sqlite"));
  const ownerB = new DatabaseSync(join(root, "owner-b.sqlite"));
  initializeTemplateOwner(ownerA);
  initializeTemplateOwner(ownerB);
  const dbA = await openClient(join(root, "client-a.sqlite"));
  const dbB = await openClient(join(root, "client-b.sqlite"));
  const authorA = createTemplateAuthoring(dbA, randomUUID);
  const authorB = createTemplateAuthoring(dbB, randomUUID);
  const credentials: string[] = [];
  const submissions: string[] = [];
  let closedA = false;
  function options(owner: DatabaseSync, name: string) {
    const submit = createTemplateOwner(owner);
    return {
      routes: [createPowerSyncCommandRoute(templateUploadOptions((command) => {
        submissions.push(name);
        return submit(command);
      }))],
      fetchCredentials: () => {
        credentials.push(name);
        return Promise.resolve(null);
      },
    };
  }
  try {
    const missing = await assemblyFor<SyncHostCapabilities>().prepare({
      profileId: "fixture/missing-upload-host", modules: [routedPowerSyncEntry],
      roots: { connector: routedPowerSyncEntry },
    });
    assert.equal(missing.status, "failed");
    assert.equal(missing.error.code, "assembly.prepare.unresolved-binding");
    const wrongContract = defineContract<RoutedPowerSyncConnectorOptions>()({
      id: PowerSyncHostContract.id, revision: 2,
    });
    const wrongHost = declareModule({
      moduleId: "fixture/wrong-upload-host", implementationId: "fixture/wrong-upload-host/input",
      owner: { authority: "sync-qualification", path: ["wrong-upload-host"] },
      provides: [wrongContract.provide()], slots: [],
    });
    const declarations = [routedPowerSyncEntry.declaration, wrongHost];
    const incompatible = await compileComposition({
      declarations,
      profile: {
        kind: "get-modular.composition-profile", schemaVersion: 1, profileId: "fixture/wrong-input-revision",
        roots: [routedPowerSyncEntry.declaration.moduleId],
        selections: declarations.map(({ moduleId, implementationId }) => ({ moduleId, implementationId })),
        bindings: [{ consumerImplementationId: routedPowerSyncEntry.declaration.implementationId,
          slotId: "host", providerImplementationIds: [wrongHost.implementationId] }],
      },
    });
    assert.equal(incompatible.ok, false);
    assert.deepEqual(incompatible.diagnostics.map(({ code }) => code), ["binding.compatibility-mismatch"]);

    const prepared = await prepareSyncUpload(assemblyFor<SyncHostCapabilities>());
    assert.equal(prepared.status, "prepared");
    const portsA = options(ownerA, "A");
    const portsB = options(ownerB, "B");
    const inputsA = { host: { [PowerSyncHostContract.id]: portsA } };
    const inputsB = { host: { [PowerSyncHostContract.id]: portsB } };
    const extraInput = { ...inputsA, unexpected: {} };
    const extra = await prepared.prepared.run({ inputs: extraInput });
    assert.equal(extra.status, "failed");
    assert.equal(extra.phase, "inputs");
    assert.equal(extra.code, "assembly.run.invalid-inputs");
    assert.deepEqual(extra.created, []);
    const extraCapability = { host: { ...inputsA.host, unexpected: true } };
    const extraPort = await prepared.prepared.run({ inputs: extraCapability });
    assert.equal(extraPort.status, "failed");
    assert.equal(extraPort.code, "assembly.run.invalid-inputs");
    assert.deepEqual(extraPort.created, []);
    const empty = await prepared.prepared.run({
      inputs: { host: { [PowerSyncHostContract.id]: { ...portsA, routes: [] } } },
    });
    assert.equal(empty.status, "failed");
    assert.equal(submissions.length, 0);
    assert.equal(credentials.length, 0);

    const [a, b] = await Promise.all([
      prepared.prepared.run({ inputs: inputsA }),
      prepared.prepared.run({ inputs: inputsB }),
    ]);
    assert.equal(a.status, "succeeded");
    assert.equal(b.status, "succeeded");
    assert.notEqual(a.roots.connector, b.roots.connector);
    portsA.fetchCredentials = () => { throw new Error("mutable option must not retarget a prepared run"); };
    assert.equal(await a.roots.connector.fetchCredentials(), null);
    assert.equal(await b.roots.connector.fetchCredentials(), null);
    assert.deepEqual(credentials, ["A", "B"]);
    assert.equal((await authorA.saveName("only A", 0)).kind, "saved");
    assert.equal((await authorB.saveName("only B", 0)).kind, "saved");
    const originalA = await authorA.createFromDraft(1);
    const originalB = await authorB.createFromDraft(1);
    assert.equal(originalA.kind, "admitted");
    assert.equal(originalB.kind, "admitted");
    assert.notEqual(originalA.requestId, originalB.requestId);
    await Promise.all([a.roots.connector.uploadData(dbA), b.roots.connector.uploadData(dbB)]);
    assert.deepEqual(submissions.toSorted((left, right) => left.localeCompare(right)), ["A", "B"]);
    assert.deepEqual(ownerA.prepare("SELECT label FROM templates").all().map(row => row.label), ["only A"]);
    assert.deepEqual(ownerB.prepare("SELECT label FROM templates").all().map(row => row.label), ["only B"]);
    assert.deepEqual(await authorA.readCreation(originalA.requestId), { kind: "known", state: "created" });
    assert.deepEqual(await authorB.readCreation(originalB.requestId), { kind: "known", state: "created" });
    assert.equal(await dbA.getNextCrudTransaction(), null);
    assert.equal(await dbB.getNextCrudTransaction(), null);
    await authorA.close();
    await dbA.close();
    ownerA.close();
    closedA = true;
    assert.equal(await b.roots.connector.fetchCredentials(), null);
    assert.deepEqual(credentials, ["A", "B", "B"]);
    assert.deepEqual(await authorB.readCreation(originalB.requestId), { kind: "known", state: "created" });
  } finally {
    try {
      if (!closedA) {
        try { await authorA.close(); await dbA.close(); } finally { ownerA.close(); }
      }
    } finally {
      try { await authorB.close(); await dbB.close(); }
      finally { ownerB.close(); await rm(root, { recursive: true, force: true }); }
    }
  }
});

await test("template draft and admission survive reopen, lost local response and lost owner acknowledgement", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-template-reopen-"));
  const ownerPath = join(root, "owner.sqlite");
  const clientPath = join(root, "client.sqlite");
  let authority = new DatabaseSync(ownerPath);
  initializeTemplateOwner(authority);
  let database = await openClient(clientPath);
  let authoring = createTemplateAuthoring(database, randomUUID);
  try {
    await authoring.saveName("D1", 0);
    await authoring.createFromDraft(1); // Deliberately discard the local response.
    const admittedView = await authoring.readDraft();
    assert.equal(admittedView.kind, "available");
    assert.ok(admittedView.creation !== null);
    const requestId = admittedView.creation.requestId;
    assert.deepEqual(admittedView.creation, { requestId, draftRevision: 1, state: "pending-or-unknown" });
    const initial = await database.getNextCrudTransaction();
    assert.ok(initial !== null);
    assert.equal(initial.crud[0]?.id, requestId);
    const originalBytes = initial.crud.map((entry) => entry.toJSON());
    assert.deepEqual(await authoring.saveName("D2", 1), { kind: "saved", draft: { name: "D2", revision: 2 } });
    assert.deepEqual(await authoring.createFromDraft(2), { kind: "refused", reason: { code: "templates.pending-creation" } });
    await authoring.close();
    await database.close();
    database = await openClient(clientPath);
    authoring = createTemplateAuthoring(database, randomUUID);
    assert.deepEqual(await authoring.readDraft(), {
      kind: "available", draft: { name: "D2", revision: 2 },
      creation: { requestId, draftRevision: 1, state: "pending-or-unknown" },
    });
    assert.deepEqual(await authoring.createFromDraft(1), { kind: "admitted", requestId, repeated: true });
    assert.deepEqual((await database.getNextCrudTransaction())?.crud.map((entry) => entry.toJSON()), originalBytes);
    const owner = createTemplateOwner(authority);
    const loseResponse = createPowerSyncUploader(templateUploadOptions(async (command) => {
      await owner(command);
      throw new Error("TEST response lost after owner commit");
    }));
    await assert.rejects(() => loseResponse(database), /TEST response lost after owner commit/);
    assert.deepEqual(await authoring.readCreation(requestId), { kind: "known", state: "pending-or-unknown" });
    assert.equal(authority.prepare("SELECT count(*) AS count FROM templates").get()?.count, 1);
    await authoring.close();
    await database.close();
    authority.close();
    authority = new DatabaseSync(ownerPath);
    database = await openClient(clientPath);
    authoring = createTemplateAuthoring(database, randomUUID);
    await createPowerSyncUploader(templateUploadOptions(createTemplateOwner(authority)))(database);
    assert.equal(authority.prepare("SELECT count(*) AS count FROM templates").get()?.count, 1);
    assert.equal(authority.prepare("SELECT count(*) AS count FROM applied").get()?.count, 1);
    assert.deepEqual(await authoring.readCreation(requestId), { kind: "known", state: "created" });
    assert.deepEqual(await authoring.createFromDraft(1), { kind: "admitted", requestId, repeated: true });
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.deepEqual(await authoring.saveName("late D1", 1),
      { kind: "refused", reason: { code: "templates.stale-draft", currentRevision: 2 } });
    const stored = authority.prepare("SELECT template_id FROM applied WHERE id = ?").get(requestId);
    assert.ok(stored !== undefined && typeof stored.template_id === "string");
    assert.equal(await createTemplateOwner(authority)({ requestId, templateId: stored.template_id, name: "changed retry" }), "denied");
    assert.equal(authority.prepare("SELECT label FROM templates").get()?.label, "D1");
    const collision = createTemplateAuthoring(database, () => requestId);
    assert.deepEqual(await collision.createFromDraft(2), { kind: "refused", reason: { code: "templates.storage-unavailable" } });
    await collision.close();
    assert.deepEqual(await authoring.readCreation(requestId), { kind: "known", state: "created" });
    assert.equal(await database.getNextCrudTransaction(), null);
    await authoring.close();
    assert.deepEqual(await authoring.readDraft(), { kind: "unavailable", reason: { code: "templates.scope-closed" } });
    assert.deepEqual(await authoring.saveName("closed", 2), { kind: "refused", reason: { code: "templates.scope-closed" } });
    assert.deepEqual(await database.getAll("SELECT label FROM template_drafts WHERE id = 'current'"), [{ label: "D2" }]);
    await database.close();
    database = await openClient(clientPath);
    authoring = createTemplateAuthoring(database, randomUUID);
    assert.deepEqual(await authoring.readDraft(), {
      kind: "available", draft: { name: "D2", revision: 2 },
      creation: { requestId, draftRevision: 1, state: "created" },
    });
  } finally {
    await authoring.close();
    await database.close();
    authority.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("template storage failures never claim saved and native enqueue failure rolls admission back", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-template-storage-"));
  const database = await openClient(join(root, "client.sqlite"));
  const authoring = createTemplateAuthoring(database, randomUUID);
  let databaseClosed = false;
  try {
    await authoring.saveName("retained", 0);
    await database.writeLock(async (tx) => { await tx.execute("PRAGMA query_only=ON"); });
    assert.deepEqual(await authoring.saveName("not saved", 1), { kind: "refused", reason: { code: "templates.storage-unavailable" } });
    assert.deepEqual(await authoring.createFromDraft(1), { kind: "refused", reason: { code: "templates.storage-unavailable" } });
    await database.writeLock(async (tx) => { await tx.execute("PRAGMA query_only=OFF"); });
    assert.deepEqual(await authoring.readDraft(), { kind: "available", draft: { name: "retained", revision: 1 }, creation: null });
    await database.writeLock(async (tx) => {
      await tx.execute(`CREATE TEMP TRIGGER reject_template_intent
        INSTEAD OF INSERT ON template_intents
        BEGIN SELECT RAISE(ABORT, 'TEST rejected native intent'); END`);
    });
    assert.deepEqual(await authoring.createFromDraft(1), { kind: "refused", reason: { code: "templates.storage-unavailable" } });
    assert.deepEqual(await database.getAll("SELECT id FROM template_receipts"), []);
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.deepEqual(await authoring.readDraft(), { kind: "available", draft: { name: "retained", revision: 1 }, creation: null });
    await database.writeLock(async (tx) => { await tx.execute("DROP TRIGGER reject_template_intent"); });
    assert.equal((await authoring.createFromDraft(1)).kind, "admitted");
    await database.close();
    databaseClosed = true;
    assert.deepEqual(await authoring.readDraft(), { kind: "unavailable", reason: { code: "templates.storage-unavailable" } });
    assert.deepEqual(await authoring.saveName("closed store", 1), { kind: "refused", reason: { code: "templates.storage-unavailable" } });
  } finally {
    await authoring.close();
    if (!databaseClosed) { await database.close(); }
    await rm(root, { recursive: true, force: true });
  }
});

await test("template receipt custody is bounded without dropping the mutable draft or retained identities", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-template-capacity-"));
  const authority = new DatabaseSync(join(root, "owner.sqlite"));
  initializeTemplateOwner(authority);
  const database = await openClient(join(root, "client.sqlite"));
  const authoring = createTemplateAuthoring(database, randomUUID);
  try {
    assert.deepEqual(await authoring.saveName("x".repeat(257), 0), { kind: "refused", reason: { code: "templates.invalid-name" } });
    assert.deepEqual(await authoring.createFromDraft(1), { kind: "refused", reason: { code: "templates.draft-missing" } });
    let firstRequest = "";
    const upload = createPowerSyncUploader(templateUploadOptions(createTemplateOwner(authority)));
    for (let index = 0; index < 8; index += 1) {
      assert.equal((await authoring.saveName(`template ${index}`, index)).kind, "saved");
      const admission = await authoring.createFromDraft(index + 1);
      assert.equal(admission.kind, "admitted");
      if (index === 0) { firstRequest = admission.requestId; }
      await upload(database);
    }
    assert.deepEqual(await authoring.saveName("ninth retained draft", 8),
      { kind: "saved", draft: { name: "ninth retained draft", revision: 9 } });
    assert.deepEqual(await authoring.createFromDraft(9), { kind: "refused", reason: { code: "templates.capacity" } });
    assert.deepEqual(await authoring.createFromDraft(1), { kind: "admitted", requestId: firstRequest, repeated: true });
    assert.equal(authority.prepare("SELECT count(*) AS count FROM templates").get()?.count, 8);
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.equal((await authoring.saveName("editing remains available", 9)).kind, "saved");
    await database.execute("UPDATE template_receipts SET status = 'future-state' WHERE id = ?", [firstRequest]);
    assert.deepEqual(await authoring.readCreation(firstRequest), { kind: "unavailable", reason: { code: "templates.storage-unavailable" } });
    assert.deepEqual(await authoring.createFromDraft(1), { kind: "refused", reason: { code: "templates.storage-unavailable" } });
  } finally {
    await authoring.close();
    await database.close();
    authority.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("public typed unsupported-transaction refusal preserves actual native queue entries", async (context) => {
  assert.equal(GroupUnsupportedCommandTransactionError, UnsupportedCommandTransactionError);
  for (const reason of ["table", "cardinality", "operation"] as const) {
    await context.test(reason, async () => {
      const root = await mkdtemp(join(tmpdir(), `sync-template-refusal-${reason}-`));
      const database = await openClient(join(root, "client.sqlite"), new Schema({
        template_intents: new Table({ template_id: column.text, label: column.text }),
        other_intents: Table.createInsertOnly({ label: column.text }),
      }));
      const protectedText = "private template contents";
      try {
        if (reason === "table") {
          await database.execute("INSERT INTO other_intents (id, label) VALUES (?, ?)", [randomUUID(), protectedText]);
        } else if (reason === "cardinality") {
          await database.writeTransaction(async (tx) => {
            await tx.execute("INSERT INTO template_intents (id, template_id, label) VALUES (?, ?, ?)", [randomUUID(), randomUUID(), protectedText]);
            await tx.execute("INSERT INTO template_intents (id, template_id, label) VALUES (?, ?, ?)", [randomUUID(), randomUUID(), protectedText]);
          });
        } else {
          const requestId = randomUUID();
          await database.execute("INSERT INTO template_intents (id, template_id, label) VALUES (?, ?, ?)", [requestId, randomUUID(), "seed"]);
          const seed = await database.getNextCrudTransaction();
          assert.ok(seed !== null);
          await seed.complete(); // Establish a real row so the next native entry is PATCH.
          await database.execute("UPDATE template_intents SET label = ? WHERE id = ?", [protectedText, requestId]);
        }
        const original = await database.getNextCrudTransaction();
        assert.ok(original !== null);
        const originalBytes = original.crud.map((entry) => entry.toJSON());
        const calls = { decode: 0, submit: 0, persist: 0 };
        const upload = createPowerSyncUploader({
          table: "template_intents",
          decode(requestId) { calls.decode += 1; return requestId; },
          async submit() { calls.submit += 1; return "unused"; },
          async persistReceipt() { calls.persist += 1; },
        });
        await assert.rejects(() => upload(database), (error: unknown) => {
          assert.ok(error instanceof UnsupportedCommandTransactionError);
          assert.equal(error.code, "sync.command-upload.unsupported-transaction");
          assert.equal(error.reason, reason);
          assert.equal(JSON.stringify(error).includes(protectedText), false);
          assert.equal(error.message.includes(protectedText), false);
          return true;
        });
        assert.deepEqual(calls, { decode: 0, submit: 0, persist: 0 });
        assert.deepEqual((await database.getNextCrudTransaction())?.crud.map((entry) => entry.toJSON()), originalBytes);
      } finally {
        await database.close();
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});
