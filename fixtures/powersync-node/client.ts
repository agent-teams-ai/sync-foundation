import { PowerSyncDatabase, Schema, Table, column } from "@powersync/node";
import { createPowerSyncConnector, createPowerSyncUploader } from "@agent-teams/sync-foundation/powersync";
import type { CommonPowerSyncDatabase, PowerSyncBackendConnector } from "@powersync/node";

const schema = new Schema({
  notes: new Table({ title: column.text, revision: column.integer }),
  command_intents: Table.createInsertOnly({
    note_id: column.text,
    expected_revision: column.integer,
    title: column.text,
  }),
  receipts: Table.createLocalOnly({ status: column.text, conflict_title: column.text }),
});

export interface RenameIntent {
  readonly requestId: string;
  readonly noteId: string;
  readonly expectedRevision: number;
  readonly title: string;
}

export type Outcome = "committed" | "conflict" | "denied";

export async function openClient(filename: string) {
  const db = new PowerSyncDatabase({
    schema,
    database: { dbFilename: filename, implementation: { type: "better-sqlite3" } },
  });
  await db.init();
  return db;
}

export async function enqueue(db: CommonPowerSyncDatabase, intent: RenameIntent) {
  await db.writeTransaction(async (tx) => {
    await tx.execute(
      "INSERT INTO command_intents (id, note_id, expected_revision, title) VALUES (?, ?, ?, ?)",
      [intent.requestId, intent.noteId, intent.expectedRevision, intent.title],
    );
  });
}

function uploadOptions(submit: (intent: RenameIntent) => Promise<Outcome>) {
  return {
    table: "command_intents",
    decode(requestId: string, payload: unknown): RenameIntent {
      if (typeof payload !== "object" || payload === null ||
          !("note_id" in payload) || !("expected_revision" in payload) || !("title" in payload) ||
          typeof payload.note_id !== "string" ||
          typeof payload.expected_revision !== "number" ||
          !Number.isSafeInteger(payload.expected_revision) || typeof payload.title !== "string") {
        throw new Error("Invalid command payload; leave it pending");
      }
      return { requestId, noteId: payload.note_id, expectedRevision: payload.expected_revision, title: payload.title };
    },
    submit,
    async persistReceipt(db: CommonPowerSyncDatabase, intent: RenameIntent, status: Outcome) {
      await db.execute(
        "INSERT OR REPLACE INTO receipts (id, status, conflict_title) VALUES (?, ?, ?)",
        [intent.requestId, status, status === "conflict" ? intent.title : null],
      );
    },
  };
}

export async function uploadOne(db: CommonPowerSyncDatabase, submit: (intent: RenameIntent) => Promise<Outcome>) {
  await createPowerSyncUploader(uploadOptions(submit))(db);
}

export function connector(api: string, session: string): PowerSyncBackendConnector {
  const headers = { Authorization: `Bearer ${session}`, "Content-Type": "application/json" };
  return createPowerSyncConnector({
    ...uploadOptions(async (intent) => {
      const response = await fetch(new URL("/rename", api), {
        method: "POST", headers, body: JSON.stringify(intent),
      });
      if (!response.ok) throw new Error("Unknown command outcome; retry same request");
      const result: unknown = await response.json();
      if (result !== "committed" && result !== "conflict" && result !== "denied") throw new Error("Invalid receipt");
      return result;
    }),
    async fetchCredentials() {
      const response = await fetch(new URL("/credentials", api), { headers });
      if (!response.ok) throw new Error("Credentials unavailable");
      const result: unknown = await response.json();
      if (!result || typeof result !== "object" || !("endpoint" in result) ||
          !("token" in result) || typeof result.endpoint !== "string" ||
          typeof result.token !== "string") throw new Error("Invalid credentials");
      return { endpoint: result.endpoint, token: result.token };
    },
  });
}
