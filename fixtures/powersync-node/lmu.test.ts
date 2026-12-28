import assert from "node:assert/strict";
import { mkdtemp, open, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { checkNamespaces } from "@get-modular/conformance";
import { assemblyFor, declareModule, implement } from "@get-modular/assembly";
import { required } from "@get-modular/core";
import { createScope, scoped } from "@get-modular/resources";
import type { PowerSyncBackendConnector } from "@powersync/common";
import { PowerSyncDatabase, Schema, Table, column } from "@powersync/node";
import { createPowerSyncGroup, PowerSyncConnectorContract, PowerSyncHostContract, routedPowerSyncEntry, powerSyncHostInput, prepareSyncUpload } from "@agent-teams/sync-foundation/get-modular";
import { createPowerSyncCommandRoute, createRoutedPowerSyncConnector } from "@agent-teams/sync-foundation/powersync";
import { PowerSyncConnectorContract as InertConnectorContract, PowerSyncHostContract as InertHostContract } from "@agent-teams/sync-foundation/get-modular/contracts";
import { createSyncPreparation } from "@agent-teams/sync-foundation/live";
import type { SyncOperation, SyncOperationResult } from "@agent-teams/sync-foundation/live";
import { createTemplateAuthoring } from "./templates-client.ts";
import { createTemplateOwner, initializeTemplateOwner } from "./templates-owner.ts";
import { templateSchema, templateUploadOptions } from "./templates-sync.ts";
import type { SyncCapabilities, SyncHostCapabilities } from "@agent-teams/sync-foundation/get-modular";
import { createUpdateRuntime } from "live-module-updates";
import type {
  UpdateAuthority, UpdateHandle, UpdateRuntime,
} from "live-module-updates";
import { createResourcesPreparation } from "live-module-updates/resources";
import { candidate, createAuthority, domainId, openSyncTestRuntime } from "./lmu.test-support.ts";

type Action = "inspect" | "upload" | "hold-upload";
type Reply = { readonly generation: string; readonly status: "ready" | "busy" | "uploaded" };

await test("LMU 0.6.0 close waits for pending public Sync construction without closing borrowed state", { timeout: 30_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-pending-construction-"));
  const database = new PowerSyncDatabase({ schema: templateSchema,
    database: { dbFilename: join(root, "client.sqlite"), implementation: { type: "better-sqlite3" } } });
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const signals = new Map<string, AbortSignal>();
  const ownerSignals = new Map<string, AbortSignal>();
  const released: string[] = [];
  const { authority } = createAuthority();
  const preparation = createSyncPreparation(database, (description, ownerResources) => {
    const generation = description.generationId;
    ownerSignals.set(generation, ownerResources.signal);
    const declaration = routedPowerSyncEntry.declaration;
    const entry = implement<SyncHostCapabilities>()(declaration, async ({ host }, { signal, resources }) => {
      signals.set(generation, signal);
      const file = await resources.setup({ name: "connector-owner",
        setup: () => open(join(root, generation + ".txt"), "w+"),
        async cleanup(value) { await value.close(); released.push(generation); },
      });
      if (generation === "B") { entered.resolve(); await finish.promise; }
      await file.stat();
      const connector: PowerSyncBackendConnector = { fetchCredentials: host.fetchCredentials, uploadData: () => Promise.resolve() };
      return { instance: connector, capabilities: { [PowerSyncConnectorContract.id]: connector } };
    }, scoped);
    return { entry, host: { routes: [], fetchCredentials: async () => null } };
  });
  const initial = preparation.open({ domainId, baseline: authority.read(), request: { attemptId: "initial", candidate: candidate("A") } });
  let runtime: UpdateRuntime<readonly [SyncOperation], SyncOperationResult> | undefined;
  try {
    await database.init();
    await database.execute("INSERT INTO template_drafts(id, label, revision) VALUES ('pending', 'borrowed', 1)");
    const prepared = await initial.prepare();
    runtime = createUpdateRuntime({ domainId, authority, preparation,
      initial: { candidate: candidate("A"), invoke: prepared.invoke, release: initial.close },
      compatibility: { check: () => ({ status: "compatible" }) },
      limits: { maxAttempts: 2, maxCandidates: 1, maxRetainedPredecessors: 1, maxActiveWork: 2 },
    });
    const result = runtime.startUpdate({ attemptId: "pending", candidate: candidate("B") });
    assert.equal(result.status, "started");
    await entered.promise;
    const signal = signals.get("B");
    assert.ok(signal);
    assert.equal(signal, ownerSignals.get("B"), "GM receives the captured native owner signal");
    const closing = runtime.close();
    assert.equal(runtime.inspect().ownershipReleased, false);
    assert.equal(result.handle.inspect().preparation.status, "pending");
    assert.equal(signal.aborted, false, "current LMU waits; close does not cancel pending preparation");
    assert.equal(released.includes("B"), false);
    finish.resolve();
    const outcome = await result.handle.completion;
    assert.equal(outcome.preparation.status, "failed");
    assert.equal(outcome.publication.status, "not-requested");
    assert.equal((await closing).complete, true);
    assert.equal(signal.aborted, true);
    assert.equal(released.filter((generation) => generation === "B").length, 1);
    assert.deepEqual(await database.getAll("SELECT label, revision FROM template_drafts"), [{ label: "borrowed", revision: 1 }]);
  } finally {
    finish.resolve();
    if (runtime === undefined) { await initial.close(); } else { await runtime.close(); }
    await database.close();
    await rm(root, { recursive: true, force: true });
  }
});

function createUploadPreparation(owner: DatabaseSync, database: PowerSyncDatabase, authority: UpdateAuthority) {
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const registered = new Set<string>();
  const released: string[] = [];
  const plans = new Map<string, string>();
  const continuations: string[] = [];
  let registration: object | undefined;
  let uploaderBusy = false;
  const preparation = createResourcesPreparation<readonly [Action], Reply>(async (preparationContext, resources) => {
    const generation = preparationContext.request.candidate.generationId;
    assert.ok(generation === "A" || generation === "B", "only the admitted fixture closures may evaluate");
    await resources.setup({
      name: `sync-generation/${generation}`,
      setup() {
        const token = {};
        registration = token;
        registered.add(generation);
        return token;
      },
      cleanup(token) {
        if (registration === token) { registration = undefined; }
        registered.delete(generation);
        released.push(generation);
      },
    });
    const group = createPowerSyncGroup({
      table: "template_intents",
      fetchCredentials: async () => null,
      decode(id: string, value: unknown) {
        assert.ok(typeof value === "object" && value !== null && "template_id" in value && "label" in value);
        assert.ok(typeof value.template_id === "string" && typeof value.label === "string");
        return { id, templateId: value.template_id, label: value.label };
      },
      async submit(command) {
        // A retained operation has no permission to mutate after its generation loses authority.
        if (authority.read().head.generationId !== generation) { throw new Error("stale-generation"); }
        owner.exec("BEGIN");
        try {
          const reserved = owner.prepare("INSERT OR IGNORE INTO applied (id) VALUES (?)").run(command.id);
          if (reserved.changes === 1) {
            owner.prepare("UPDATE templates SET label = ?, revision = revision + 1 WHERE id = ?").run(command.label, command.templateId);
          }
          owner.exec("COMMIT");
          return "committed";
        } catch (error) {
          owner.exec("ROLLBACK");
          throw error;
        }
      },
      async persistReceipt(db, command, receipt) {
        await db.execute("INSERT OR REPLACE INTO template_receipts (id, status) VALUES (?, ?)", [command.id, receipt]);
      },
    });
    const declaration = declareModule({
      moduleId: "fixture/sync-upload-host", implementationId: `fixture/sync-upload-host/${generation.toLowerCase()}`,
      owner: { authority: "sync-qualification", path: ["lmu"] }, provides: [],
      slots: [PowerSyncConnectorContract.slot("connector", required())],
    });
    const host = implement<SyncCapabilities>()(declaration, async (deps) => ({ instance: deps.connector, capabilities: {} }));
    const selected = await assemblyFor<SyncCapabilities>().prepare({
      profileId: "fixture/sync-upload", modules: [group, host], roots: { uploader: host },
    });
    assert.equal(selected.status, "prepared", JSON.stringify(selected));
    plans.set(generation, selected.composition.digest);
    const built = await selected.prepared.run({ scope: resources });
    assert.equal(built.status, "succeeded");
    return {
      async invoke(invocation, action): Promise<Reply> {
        if (action === "inspect") { return { generation, status: "ready" }; }
        if (uploaderBusy) { return { generation, status: "busy" }; }
        uploaderBusy = true;
        try {
          if (action === "hold-upload") {
            entered.resolve();
            await resume.promise;
            const bound = await invocation.invoke("inspect");
            assert.equal(bound.status, "returned");
            continuations.push(bound.generationId);
          }
          await built.roots.uploader.uploadData(database);
          return { generation, status: "uploaded" };
        } finally {
          uploaderBusy = false;
        }
      },
    };
  });
  return { preparation, entered, resume, registered, released, plans, continuations,
    hasRegistration: () => registration !== undefined };
}

await test("packed LMU replaces a GM upload host while one durable queue and pending work remain owned", { timeout: 120_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-lmu-"));
  const owner = new DatabaseSync(join(root, "authority.sqlite"));
  owner.exec("CREATE TABLE templates (id TEXT PRIMARY KEY, label TEXT NOT NULL, revision INTEGER NOT NULL); CREATE TABLE applied (id TEXT PRIMARY KEY);");
  owner.prepare("INSERT INTO templates VALUES (?, ?, 1)").run("template", "original");
  const database = new PowerSyncDatabase({
    schema: new Schema({
      template_intents: Table.createInsertOnly({ template_id: column.text, label: column.text }),
      template_receipts: Table.createLocalOnly({ status: column.text }),
      drafts: Table.createLocalOnly({ text: column.text }),
    }),
    database: { dbFilename: join(root, "client.sqlite"), implementation: { type: "better-sqlite3" } },
  });
  const { authority, published } = createAuthority();
  const { preparation, entered, resume, registered, released, plans, continuations, hasRegistration } =
    createUploadPreparation(owner, database, authority);
  let runtime: UpdateRuntime<readonly [Action], Reply> | undefined;
  let update: UpdateHandle | undefined;
  try {
    await database.init();
    await database.execute("INSERT INTO drafts (id, text) VALUES (?, ?)", ["draft", "unsent text"]);
    await database.execute("INSERT INTO template_intents (id, template_id, label) VALUES (?, ?, ?)", ["original-request", "template", "offline change"]);
    const initial = preparation.open({ domainId, request: { attemptId: "initial", candidate: candidate("A") }, baseline: authority.read() });
    try {
      const entry = await initial.prepare();
      runtime = createUpdateRuntime({
        domainId, authority, preparation,
        initial: { candidate: candidate("A"), invoke: entry.invoke, release: initial.close },
        compatibility: { check: ({ candidate: proposed }) => proposed.contract.id === domainId && proposed.contract.revision === "1"
          ? { status: "compatible" } : { status: "refused", reason: "schema-incompatible" } },
        limits: { maxAttempts: 4, maxCandidates: 2, maxRetainedPredecessors: 2, maxActiveWork: 8 },
      });
    } catch (error) {
      await initial.close();
      throw error;
    }
    const incompatible = runtime.startUpdate({ attemptId: "incompatible", candidate: candidate("C", "2") });
    assert.equal(incompatible.status, "started");
    assert.equal((await incompatible.handle.completion).planning.status, "refused");
    assert.deepEqual([...registered], ["A"], "incompatible candidates must not acquire resources");
    const pending = runtime.invoke("hold-upload");
    await entered.promise;
    const started = runtime.startUpdate({ attemptId: "replace", candidate: candidate("B") });
    assert.equal(started.status, "started");
    update = started.handle;
    await published.promise;
    assert.equal((await update.firstPublication).status, "unknown");
    const current = await runtime.invoke("inspect");
    assert.equal(current.status, "returned");
    assert.deepEqual(current.value, { generation: "B", status: "ready" });
    assert.equal(update.inspect().publication.status, "unknown");
    const busy = await runtime.invoke("upload");
    assert.equal(busy.status, "returned");
    assert.equal(busy.value.status, "busy", "the replacement must not create a second uploader");
    assert.ok(await database.getNextCrudTransaction());
    assert.deepEqual(released, [], "A remains owned while its actual invocation is pending");
    assert.notEqual(plans.get("A"), plans.get("B"), "the whole GM plan records its changed host binding");
    await update.reconcile();
    resume.resolve();
    const old = await pending;
    assert.equal(old.status, "failed");
    assert.equal(old.generationId, "A");
    assert.deepEqual(continuations, ["A"], "the retained continuation must not silently enter B");
    assert.ok(await database.getNextCrudTransaction(), "fenced A must leave the original intent pending");
    assert.deepEqual(owner.prepare("SELECT label, revision FROM templates").all().map(row => ({ ...row })), [{ label: "original", revision: 1 }]);
    const settled = await update.completion;
    assert.equal(settled.publication.status, "committed");
    assert.deepEqual(released, ["A"]);
    assert.ok(hasRegistration(), "late A cleanup must preserve B's registration");
    const replacement = await runtime.invoke("upload");
    assert.equal(replacement.status, "returned");
    assert.equal(replacement.value.status, "uploaded");
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.deepEqual(await database.getAll("SELECT id, status FROM template_receipts"), [{ id: "original-request", status: "committed" }]);
    await runtime.invoke("upload");
    assert.deepEqual(owner.prepare("SELECT label, revision FROM templates").all().map(row => ({ ...row })), [{ label: "offline change", revision: 2 }]);
    assert.equal(owner.prepare("SELECT COUNT(*) AS count FROM applied").get()?.count, 1);
    const closed = await runtime.close();
    assert.equal(closed.complete, true);
    assert.equal(runtime.inspect().ownershipReleased, true);
    assert.deepEqual(released, ["A", "B"]);
    assert.equal(registered.size, 0);
    assert.equal(hasRegistration(), false);
    assert.deepEqual(await database.getAll("SELECT text FROM drafts"), [{ text: "unsent text" }], "borrowed durable state outlives both generations");
    assert.equal((await runtime.invoke("inspect")).status, "refused");
  } finally {
    resume.resolve();
    await update?.reconcile();
    await runtime?.close();
    await database.close();
    owner.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("public live Sync preparation retains committed in-flight A and admits B through the sole native FIFO", { timeout: 120_000 }, async () => {
  assert.equal(InertConnectorContract, PowerSyncConnectorContract, "old and new public paths share one descriptor identity");
  assert.equal(InertHostContract, PowerSyncHostContract);
  const root = await mkdtemp(join(tmpdir(), "sync-public-live-"));
  const owner = new DatabaseSync(join(root, "owner.sqlite"));
  initializeTemplateOwner(owner);
  const database = new PowerSyncDatabase({ schema: templateSchema,
    database: { dbFilename: join(root, "client.sqlite"), implementation: { type: "better-sqlite3" } } });
  const { authority } = createAuthority();
  const authoring = createTemplateAuthoring(database, randomUUID);
  const submit = createTemplateOwner(owner);
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const opened: string[] = [];
  const released: string[] = [];
  const credentialReads: string[] = [];
  let loseBReceipt = true;
  let selectedB = 0;
  const successorEntry = implement<SyncHostCapabilities>()(routedPowerSyncEntry.declaration, ({ host }) => {
    selectedB++;
    const connector = createRoutedPowerSyncConnector(host);
    return Promise.resolve({ instance: connector, capabilities: { [PowerSyncConnectorContract.id]: connector } });
  });
  let runtime: UpdateRuntime<readonly [SyncOperation], SyncOperationResult> | undefined;
  let update: UpdateHandle | undefined;
  const preparation = createSyncPreparation(database, async (description, resources) => {
    const generation = description.generationId;
    assert.equal(description.closureId, candidate(generation).closureId);
    assert.ok(["A", "B", "broken"].includes(generation));
    const file = await resources.setup({ name: "native-connector-owner",
      setup: () => open(join(root, generation + ".txt"), "w+"),
      async cleanup(value) { await value.close(); released.push(generation); },
    });
    opened.push(generation);
    await file.writeFile(generation);
    if (generation === "broken") { throw new Error("Admitted test provider failed during preparation"); }
    async function verifyResource() {
      const bytes = Buffer.alloc(generation.length);
      await file.read(bytes, 0, bytes.length, 0);
      assert.equal(bytes.toString(), generation, "use the actual original generation resource");
    }
    return {
      entry: generation === "A" ? routedPowerSyncEntry : successorEntry,
      host: {
        routes: [createPowerSyncCommandRoute(templateUploadOptions(async (command) => {
          // Real effect admission is owned by the receiver, not the LMU lease.
          assert.equal(authority.read().head.generationId, generation);
          const result = await submit(command);
          if (generation === "A") {
            entered.resolve();
            await resume.promise;
            await verifyResource();
          } else if (loseBReceipt) {
            loseBReceipt = false;
            throw new Error("fixture-lost-B-receipt");
          }
          return result;
        }))],
        async fetchCredentials() {
          await verifyResource();
          credentialReads.push(generation);
          return null;
        },
      },
    };
  });
  try {
    await database.init();
    assert.equal((await authoring.saveName("First admitted edit", 0)).kind, "saved");
    const original = await authoring.createFromDraft(1);
    assert.equal(original.kind, "admitted");
    assert.equal((await authoring.saveName("Newer retained edit", 1)).kind, "saved");
    runtime = await openSyncTestRuntime(authority, preparation);
    const incompatible = runtime.startUpdate({ attemptId: "incompatible", candidate: candidate("C", "2") });
    assert.equal(incompatible.status, "started");
    assert.equal((await incompatible.handle.completion).planning.status, "refused");
    assert.deepEqual(opened, ["A"]);
    const failed = runtime.startUpdate({ attemptId: "failed-prepare", candidate: candidate("broken") });
    assert.equal(failed.status, "started");
    assert.equal((await failed.handle.completion).preparation.status, "failed");
    assert.deepEqual(released, ["broken"]);
    const pending = runtime.invoke("upload");
    await entered.promise;
    assert.equal(owner.prepare("SELECT COUNT(*) AS count FROM applied").get()?.count, 1);
    assert.deepEqual(await authoring.readCreation(original.requestId), { kind: "known", state: "pending-or-unknown" });
    const successor = runtime.startUpdate({ attemptId: "replace", candidate: candidate("B") });
    assert.equal(successor.status, "started");
    update = successor.handle;
    assert.equal((await update.firstPublication).status, "unknown");
    assert.equal((await update.reconcile()).publication.status, "committed");
    assert.deepEqual(await runtime.invoke("fetch-credentials"), { status: "returned", generationId: "B", value: { kind: "credentials", credentials: null } });
    assert.deepEqual(credentialReads, ["B"]);
    assert.equal(selectedB, 1, "the selected B entry, not the default entry, was constructed");
    assert.deepEqual(await runtime.invoke("upload"), { status: "returned", generationId: "B", value: { kind: "busy" } });
    assert.ok(await database.getNextCrudTransaction());
    assert.deepEqual(released, ["broken"], "A still owns its in-flight operation after B is useful");
    resume.resolve();
    assert.deepEqual(await pending, { status: "returned", generationId: "A", value: { kind: "uploaded" } });
    assert.equal((await update.completion).publication.status, "committed");
    assert.deepEqual(released, ["broken", "A"]);
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.deepEqual(await authoring.readCreation(original.requestId), { kind: "known", state: "created" });
    const next = await authoring.createFromDraft(2);
    assert.equal(next.kind, "admitted");
    assert.notEqual(next.requestId, original.requestId);
    const lost = await runtime.invoke("upload");
    assert.equal(lost.status, "failed");
    assert.equal(lost.generationId, "B");
    assert.equal(owner.prepare("SELECT COUNT(*) AS count FROM applied").get()?.count, 2);
    assert.deepEqual(await authoring.readCreation(next.requestId), { kind: "known", state: "pending-or-unknown" });
    assert.ok(await database.getNextCrudTransaction(), "lost receipt must preserve the original FIFO head");
    assert.deepEqual(await runtime.invoke("upload"), { status: "returned", generationId: "B", value: { kind: "uploaded" } });
    assert.deepEqual(await authoring.readCreation(next.requestId), { kind: "known", state: "created" });
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.equal(owner.prepare("SELECT COUNT(*) AS count FROM applied").get()?.count, 2);
    assert.deepEqual(owner.prepare("SELECT label FROM templates ORDER BY label").all().map(row => row.label),
      ["First admitted edit", "Newer retained edit"]);
    assert.equal((await runtime.close()).complete, true);
    assert.equal(runtime.inspect().ownershipReleased, true);
    assert.deepEqual(released, ["broken", "A", "B"]);
    assert.deepEqual(await database.getAll("SELECT label, revision FROM template_drafts"), [{ label: "Newer retained edit", revision: 2 }]);
    assert.equal((await runtime.invoke("upload")).status, "refused");
  } finally {
    resume.resolve();
    try { await update?.reconcile(); await runtime?.close(); }
    finally {
      try { await authoring.close(); await database.close(); }
      finally { owner.close(); await rm(root, { recursive: true, force: true }); }
    }
  }
});

await test("D19 static root keeps purity and refuses missing or foreign scope before factories", async () => {
  let credentials = 0;
  const host = { routes: [createPowerSyncCommandRoute({ table: "commands", decode: (id: string) => id,
    submit: async () => { throw Error("unused upload"); }, persistReceipt: async () => { throw Error("unused receipt"); } })],
    fetchCredentials: async () => { credentials++; return null; } };
  const inputs = { host: { [PowerSyncHostContract.id]: host } };
  const pure = await prepareSyncUpload(assemblyFor<SyncHostCapabilities>());
  assert.equal(pure.status, "prepared");
  const staticallyPure = await pure.prepared.run({ inputs });
  assert.equal(staticallyPure.status, "succeeded");
  assert.equal(await staticallyPure.roots.connector.fetchCredentials(), null);
  assert.equal(credentials, 1);
  assert.deepEqual(pure.composition.plan.selections.map(row => row.implementationId).toSorted(),
    ["sync-foundation/powersync-upload-input", "sync-foundation/upload-host/borrowed"]);
  checkNamespaces({ namespace: "sync-foundation", declarations: [routedPowerSyncEntry.declaration, powerSyncHostInput.declaration] });
  let factories = 0; let released = 0;
  const resourceful = implement<SyncHostCapabilities>()(routedPowerSyncEntry.declaration, async ({ host: ports }, { resources }) => {
    factories++;
    await resources.setup({ name: "preflight-custody", setup: () => Promise.resolve({}), cleanup: () => { released++; } });
    const connector = { fetchCredentials: ports.fetchCredentials, uploadData: async () => { throw Error("unused upload"); } };
    return { instance: connector, capabilities: { [PowerSyncConnectorContract.id]: connector } };
  }, scoped);
  const prepared = await prepareSyncUpload(assemblyFor<SyncHostCapabilities>(), resourceful);
  assert.equal(prepared.status, "prepared");
  assert.equal(prepared.composition.digest, pure.composition.digest, "scope requirements do not change the D19 logical module plan");
  const root = createScope({ name: "D19-static-root" });
  try {
    for (const options of [{ inputs }, { inputs, scope: { ...root.resources } }]) {
      const result: unknown = await Reflect.apply(prepared.prepared.run, undefined, [options]);
      assert.ok(typeof result === "object" && result !== null && "status" in result && "code" in result && "created" in result);
      assert.equal(result.status, "failed");
      assert.equal(result.code, "assembly.run.invalid-context");
      assert.deepEqual(result.created, []);
      assert.equal(factories, 0, "scope admission precedes every factory side effect");
    }
    const built = await prepared.prepared.run({ inputs, scope: root.resources, signal: root.resources.signal });
    assert.equal(built.status, "succeeded");
    assert.equal(factories, 1);
  } finally { assert.equal((await root.control.close()).complete, true); }
  assert.equal(released, 1);
});
