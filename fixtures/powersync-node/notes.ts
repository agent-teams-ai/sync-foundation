import { Schema, Table, column } from "@powersync/common";
import { createPowerSyncConnector, createPowerSyncUploader } from "@agent-teams/sync-foundation/powersync";
import type { CommonPowerSyncDatabase, PowerSyncBackendConnector } from "@powersync/common";
import type { Outcome, RenameIntent } from "./notes-command.contracts.ts";
import { writeNoteReceipt } from "./notes-receipts.ts";
import type { NotesRecoveryConnectorPass } from "./notes-recovery.composition-contracts.ts";
import { recoveryContractFailure } from "./notes-recovery.failure.ts";
import { fetchNotesRecoveryCredentials, submitRecordedNoteRename } from "./notes-recovery.transport.ts";

export type { Outcome, RenameIntent } from "./notes-command.contracts.ts";

/** The two built reference apps share use cases, but admit distinct saved formats. */
export function createNotesTables(version: 1 | 2 = 2) {
  return {
    notes: new Table({ title: column.text, revision: column.integer }),
    command_intents: Table.createInsertOnly({
      schema_version: column.integer,
      note_id: column.text,
      expected_revision: column.integer,
      title: column.text,
      recovery_incarnation: column.text,
      valid_until: column.integer,
    }),
    note_drafts: Table.createLocalOnly({
      format_version: column.integer,
      title: column.text,
      revision: column.integer,
      base_revision: column.integer,
      ...(version === 2 ? { annotation: column.text } : {}),
    }),
    receipts: Table.createLocalOnly({
      status: column.text,
      conflict_title: column.text,
      note_id: column.text,
      draft_revision: column.integer,
      submitted_title: column.text,
      expected_revision: column.integer,
      accepted_revision: column.integer,
      resolution_of: column.text,
      admission_order: column.integer,
      recovery_command: column.text,
      recovery_receipt: column.text,
      recovery_lookup: column.text,
    }, {
      indexes: {
        note_draft_revision: ["note_id", "draft_revision"],
        note_admission_order: ["note_id", "admission_order"],
      },
    }),
    notes_recovery_scope: Table.createLocalOnly({
      target_id: column.text, actor_id: column.text, incarnation: column.text,
      checked_at: column.integer, valid_until: column.integer, continuity_hold: column.integer,
    }),
  };
}

export function createNotesSchema(version: 1 | 2 = 2) {
  return new Schema(createNotesTables(version));
}

export const schema = createNotesSchema();

export const commandSchemaVersion = 1;
export const maximumPendingCommands = 8;
export const maximumTitleLength = 256;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const admitting = new WeakSet<CommonPowerSyncDatabase>();

/** One transient admission guard, shared by both reference entry paths. */
export function reserveNoteAdmission(db: CommonPowerSyncDatabase): (() => void) | null {
  if (admitting.has(db)) { return null; }
  admitting.add(db);
  return () => { admitting.delete(db); };
}

// This fixture Host owns one database handle per account (no multi-tab writers).
// Refuse concurrent admission; retain no second queue or retry scheduler. The
// real engine count remains authoritative across reopen and upload completion.
export async function enqueue(db: CommonPowerSyncDatabase, intent: RenameIntent) {
  if (!uuid.test(intent.requestId) || !uuid.test(intent.noteId) ||
      !Number.isSafeInteger(intent.expectedRevision) || intent.expectedRevision < 1 ||
      intent.title.length > maximumTitleLength) {
    throw new Error("Intent exceeds the admitted command shape");
  }
  const release = reserveNoteAdmission(db);
  if (release === null) { throw new Error("Concurrent intent admission refused"); }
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
    release();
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
      await db.writeTransaction((tx) => writeNoteReceipt(tx, intent, status));
    },
  };
}

export async function uploadOne(db: CommonPowerSyncDatabase, submit: (intent: RenameIntent) => Promise<Outcome>) {
  await createPowerSyncUploader(uploadOptions(submit))(db);
}

function noteAuthorityHeaders(session: string) {
  return { Authorization: `Bearer ${session}`, "Content-Type": "application/json" };
}

/** The same legacy owner transport is used by single and routed compositions. */
export function createNoteAuthoritySubmission(
  api: string, session: string, onAccessDenied?: () => void,
): (intent: RenameIntent) => Promise<Outcome> {
  const headers = noteAuthorityHeaders(session);
  return async (intent) => {
    const response = await fetch(new URL("/rename", api), {
      method: "POST", headers, body: JSON.stringify(intent),
    });
    if (response.status === 401 || response.status === 403) { onAccessDenied?.(); }
    if (!response.ok) { throw new Error("Unknown command outcome; retry same request"); }
    const result: unknown = await response.json();
    if (result !== "committed" && result !== "conflict" && result !== "denied") { throw new Error("Invalid receipt"); }
    return result;
  };
}

export function connector(api: string, session: string, onAccessDenied?: () => void): PowerSyncBackendConnector;
export function connector(
  api: string, session: () => string | undefined, onAccessDenied: () => void, pass: NotesRecoveryConnectorPass,
): PowerSyncBackendConnector;
export function connector(
  api: string, session: string | (() => string | undefined), onAccessDenied?: () => void, pass?: NotesRecoveryConnectorPass,
): PowerSyncBackendConnector {
  if (typeof session === "function") {
    if (pass === undefined || onAccessDenied === undefined) { throw recoveryContractFailure(); }
    const capture = () => ({ session: session(), assertCurrent: pass.assertCurrent, onAccessDenied });
    return createPowerSyncConnector({
      ...pass.prepared.uploadOptions({
        submitOriginal: (original) => submitRecordedNoteRename(api, original, capture()),
        assertCurrent: pass.assertCurrent,
        ...(pass.selection === undefined ? {} : { selection: pass.selection }),
      }),
      fetchCredentials: () => fetchNotesRecoveryCredentials(api, capture()),
    });
  }
  const headers = noteAuthorityHeaders(session);
  return createPowerSyncConnector({
    ...uploadOptions(createNoteAuthoritySubmission(api, session, onAccessDenied)),
    async fetchCredentials() {
      const response = await fetch(new URL("/credentials", api), { headers });
      if (response.status === 401 || response.status === 403) { onAccessDenied?.(); }
      if (!response.ok) { throw new Error("Credentials unavailable"); }
      const result: unknown = await response.json();
      if (typeof result !== "object" || result === null || !("endpoint" in result) ||
          !("token" in result) || typeof result.endpoint !== "string" ||
          typeof result.token !== "string") { throw new Error("Invalid credentials"); }
      return { endpoint: result.endpoint, token: result.token };
    },
  });
}
