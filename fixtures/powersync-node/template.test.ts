import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { PowerSyncDatabase, Schema, Table, column } from "@powersync/node";
import { assemblyFor, declareModule, implement } from "@get-modular/assembly";
import { required } from "@get-modular/core";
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

test("independent template host composes the SDK with real GM and a SQLite authority", async () => {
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
    assert.notEqual(absent.status, "prepared");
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
    const selected = await assemblyFor<SyncCapabilities>().prepare({
      profileId: "fixture/templates",
      modules: [group, host],
      roots: { templates: host },
    });
    assert.equal(selected.status, "prepared");
    if (selected.status !== "prepared") throw new Error("Template composition rejected");
    const outcome = await selected.prepared.run({ signal: new AbortController().signal });
    assert.equal(outcome.status, "succeeded");
    if (outcome.status !== "succeeded") throw new Error("Template composition did not start");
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
