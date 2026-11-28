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
import { createPowerSyncGroup, PowerSyncConnectorContract } from "@agent-teams/sync-foundation/get-modular";
import type { SyncCapabilities } from "@agent-teams/sync-foundation/get-modular";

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

await test("independent template host composes the SDK with real GM and a SQLite authority", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-template-"));
  const authority = new DatabaseSync(join(root, "owner.sqlite"));
  authority.exec("CREATE TABLE templates (id TEXT PRIMARY KEY, label TEXT NOT NULL); CREATE TABLE applied (id TEXT PRIMARY KEY);");
  const database = new PowerSyncDatabase({
    schema: new Schema({
      template_intents: Table.createInsertOnly({ template_id: column.text, label: column.text }),
      template_receipts: Table.createLocalOnly({ status: column.text }),
    }),
    database: { dbFilename: join(root, "client.sqlite"), implementation: { type: "better-sqlite3" } },
  });
  try {
    await database.init();
    const absent = await assemblyFor<SyncCapabilities>().prepare({
      profileId: "fixture/templates-missing",
      modules: [host],
      roots: { templates: host },
    });
    assert.equal(absent.status, "failed");
    assert.equal(absent.error.code, "assembly.prepare.unresolved-binding");
    const templateId = randomUUID();
    const requestId = randomUUID();
    await database.writeTransaction(async (tx) => {
      await tx.execute("INSERT INTO template_intents (id, template_id, label) VALUES (?, ?, ?)", [requestId, templateId, "new template"]);
    });
    const group = createPowerSyncGroup({
      table: "template_intents",
      fetchCredentials: async () => null,
      decode(id: string, payload: unknown) {
        assert.ok(typeof payload === "object" && payload !== null && "template_id" in payload && "label" in payload);
        assert.ok(typeof payload.template_id === "string" && typeof payload.label === "string");
        return { id, templateId: payload.template_id, label: payload.label };
      },
      async submit(command) {
        authority.exec("BEGIN");
        try {
          const reserved = authority.prepare("INSERT OR IGNORE INTO applied (id) VALUES (?)").run(command.id);
          if (reserved.changes === 1) {
            authority.prepare("INSERT INTO templates (id, label) VALUES (?, ?)").run(command.templateId, command.label);
          }
          authority.exec("COMMIT");
          return "created";
        } catch (error) {
          authority.exec("ROLLBACK");
          throw error;
        }
      },
      async persistReceipt(db, command, receipt) {
        await db.execute("INSERT OR REPLACE INTO template_receipts (id, status) VALUES (?, ?)", [command.id, receipt]);
      },
    });
    const nextContract = defineContract<PowerSyncBackendConnector>()({
      id: "sync-foundation/powersync-connector", revision: 2,
    });
    const incompatibleHost = implement<CapabilitiesOf<typeof nextContract>>()(declareModule({
      moduleId: "fixture/templates", implementationId: "fixture/templates-next",
      owner: { authority: "sync-qualification", path: ["templates"] },
      provides: [], slots: [nextContract.slot("connector", required())],
    }), async (deps) => ({ instance: deps.connector, capabilities: {} }));
    // Typed Assembly already rejects combining these revision maps. Qualify
    // the runtime admission boundary with their genuine public declarations.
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
    assert.equal((authority.prepare("SELECT label FROM templates WHERE id = ?").get(templateId))?.label, "new template");
    assert.deepEqual(await database.getAll("SELECT status FROM template_receipts WHERE id = ?", [requestId]), [{ status: "created" }]);
    assert.equal(await database.getNextCrudTransaction(), null);
  } finally {
    await database.close();
    authority.close();
    await rm(root, { recursive: true, force: true });
  }
});
