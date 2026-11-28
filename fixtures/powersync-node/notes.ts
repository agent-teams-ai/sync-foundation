import { Schema, Table, column } from "@powersync/common";
import { createPowerSyncConnector, createPowerSyncUploader } from "@agent-teams/sync-foundation/powersync";
import type { CommonPowerSyncDatabase, PowerSyncBackendConnector } from "@powersync/common";

export const schema = new Schema({
  notes: new Table({ title: column.text, revision: column.integer }),
  command_intents: Table.createInsertOnly({
    schema_version: column.integer,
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

export const commandSchemaVersion = 1;
export const maximumPendingCommands = 8;
export const maximumTitleLength = 256;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const admitting = new WeakSet<CommonPowerSyncDatabase>();

// This fixture Host owns one database handle per account (no multi-tab writers).
// Refuse concurrent admission; retain no second queue or retry scheduler. The
// real engine count remains authoritative across reopen and upload completion.
export async function enqueue(db: CommonPowerSyncDatabase, intent: RenameIntent) {
  if (!uuid.test(intent.requestId) || !uuid.test(intent.noteId) ||
      !Number.isSafeInteger(intent.expectedRevision) || intent.expectedRevision < 1 ||
      intent.title.length > maximumTitleLength) {
    throw new Error("Intent exceeds the admitted command shape");
  }
  if (admitting.has(db)) { throw new Error("Concurrent intent admission refused"); }
  admitting.add(db);
  try {
    if ((await db.getUploadQueueStats()).count >= maximumPendingCommands) {
      throw new Error("Native command queue is full");
    }
    const pending = await db.getCrudBatch(maximumPendingCommands);
    if (pending !== null && pending.crud.some((entry) => entry.table === "command_intents" &&
        typeof entry.opData?.note_id === "string" && entry.opData.note_id.toLowerCase() === intent.noteId.toLowerCase())) {
      throw new Error("Resource already has a pending immutable command");
    }
    await db.writeTransaction(async (tx) => {
      await tx.execute(
        "INSERT INTO command_intents (id, schema_version, note_id, expected_revision, title) VALUES (?, ?, ?, ?, ?)",
        [intent.requestId, commandSchemaVersion, intent.noteId, intent.expectedRevision, intent.title],
      );
    });
  } finally {
    admitting.delete(db);
  }
}

export function uploadOptions(submit: (intent: RenameIntent) => Promise<Outcome>) {
  return {
    table: "command_intents",
    decode(requestId: string, payload: unknown): RenameIntent {
      if (typeof payload !== "object" || payload === null ||
          !("note_id" in payload) || !("expected_revision" in payload) || !("title" in payload) ||
          typeof payload.note_id !== "string" ||
          typeof payload.expected_revision !== "number" ||
          !Number.isSafeInteger(payload.expected_revision) || payload.expected_revision < 1 ||
          typeof payload.title !== "string") {
        throw new Error("Invalid command payload; leave it pending");
      }
      // The sole legacy shape had these same validated fields and no version.
      if ("schema_version" in payload && payload.schema_version !== null &&
          payload.schema_version !== commandSchemaVersion) {
        throw new Error("Unsupported command schema version; leave it pending");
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
      if (!response.ok) { throw new Error("Unknown command outcome; retry same request"); }
      const result: unknown = await response.json();
      if (result !== "committed" && result !== "conflict" && result !== "denied") { throw new Error("Invalid receipt"); }
      return result;
    }),
    async fetchCredentials() {
      const response = await fetch(new URL("/credentials", api), { headers });
      if (!response.ok) { throw new Error("Credentials unavailable"); }
      const result: unknown = await response.json();
      if (typeof result !== "object" || result === null || !("endpoint" in result) ||
          !("token" in result) || typeof result.endpoint !== "string" ||
          typeof result.token !== "string") { throw new Error("Invalid credentials"); }
      return { endpoint: result.endpoint, token: result.token };
    },
  });
}
