import { PowerSyncDatabase, Schema, Table, column, UpdateType } from "@powersync/node";
import type { CommonPowerSyncDatabase, PowerSyncBackendConnector } from "@powersync/node";

const schema = new Schema({
  notes: new Table({ title: column.text, revision: column.integer }),
  command_intents: Table.createInsertOnly({
    note_id: column.text,
    expected_revision: column.integer,
    title: column.text,
  }),
  receipts: Table.createLocalOnly({ status: column.text }),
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

export async function uploadOne(
  db: CommonPowerSyncDatabase,
  submit: (intent: RenameIntent) => Promise<Outcome>,
) {
  const tx = await db.getNextCrudTransaction();
  if (!tx) return;
  const entry = tx.crud[0];
  if (tx.crud.length !== 1 || !entry || entry.table !== "command_intents" ||
      entry.op !== UpdateType.PUT || !entry.opData) {
    throw new Error("Unrecognized command transaction; leave it pending");
  }
  const { note_id, expected_revision, title } = entry.opData;
  if (typeof note_id !== "string" || typeof expected_revision !== "number" ||
      !Number.isSafeInteger(expected_revision) || typeof title !== "string") {
    throw new Error("Invalid command payload; leave it pending");
  }
  const status = await submit({
    requestId: entry.id,
    noteId: note_id,
    expectedRevision: expected_revision,
    title,
  });
  // A transport failure throws before any completion. Receipt is written
  // first, so a lost local completion can replay the same server request.
  await db.execute(
    "INSERT OR REPLACE INTO receipts (id, status) VALUES (?, ?)",
    [entry.id, status],
  );
  await tx.complete();
}

export function connector(api: string, session: string): PowerSyncBackendConnector {
  const headers = { Authorization: `Bearer ${session}`, "Content-Type": "application/json" };
  return {
    async fetchCredentials() {
      const response = await fetch(new URL("/credentials", api), { headers });
      if (!response.ok) throw new Error("Credentials unavailable");
      const result: unknown = await response.json();
      if (!result || typeof result !== "object" || !("endpoint" in result) ||
          !("token" in result) || typeof result.endpoint !== "string" ||
          typeof result.token !== "string") throw new Error("Invalid credentials");
      return { endpoint: result.endpoint, token: result.token };
    },
    async uploadData(db) {
      await uploadOne(db, async (intent) => {
        const response = await fetch(new URL("/rename", api), {
          method: "POST", headers, body: JSON.stringify(intent),
        });
        if (!response.ok) throw new Error("Unknown command outcome; retry same request");
        const result: unknown = await response.json();
        if (result !== "committed" && result !== "conflict" && result !== "denied") {
          throw new Error("Invalid receipt");
        }
        return result;
      });
    },
  };
}
