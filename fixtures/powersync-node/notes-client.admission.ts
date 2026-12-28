import type { CommonPowerSyncDatabase, Transaction } from "@powersync/common";
import {
  commandSchemaVersion,
  maximumPendingCommands,
  reserveNoteAdmission,
} from "./notes-data.ts";
import {
  inspectNoteQueue,
  isNoteId,
  isRevision,
  readAdmission,
  readDraft,
  readProjection,
  readSubmission,
} from "./notes-client.storage.ts";
import type { NotesReader, SubmissionRecord } from "./notes-client.storage.ts";
import type { DraftAdmission, NoteReason } from "./notes-client.contracts.ts";
import type { NotesRecoveryFeature, RecordedNoteRename } from "./notes-recovery.contracts.ts";
import { NotesRecoveryFailure, recoveryRestrictionFailure } from "./notes-recovery.failure.ts";

interface ConflictResolution {
  readonly requestId: string;
  readonly observedRevision: number;
}

interface NoteDraftAdmission {
  readonly createRequestId: (reader: NotesReader) => Promise<string>;
  readonly version: 1 | 2;
  readonly noteId: string;
  readonly draftRevision: number;
  readonly resolution?: ConflictResolution;
  readonly recovery?: NotesRecoveryFeature;
  readonly otherCommandTables?: readonly string[];
}

interface AdmissionWrite {
  readonly original: RecordedNoteRename;
  readonly draftRevision: number;
  readonly order: number;
  readonly resolutionOf: string | null;
}

function assertAdmissionCurrent(
  input: NoteDraftAdmission,
  guard: () => NoteReason | null,
  original: RecordedNoteRename,
): void {
  const denied = guard();
  if (denied?.code === "notes.access-expired" || denied?.code === "notes.scope-closed") {
    throw new NotesRecoveryFailure({ kind: "unavailable", reason: denied });
  }
  const scope = input.recovery?.current();
  if (scope?.admission.kind === "held") {
    throw recoveryRestrictionFailure(scope.admission.reason);
  }
  if (original.format !== "bounded-v2" || scope === undefined) {
    return;
  }
  if (original.command.recovery.validUntil <= scope.evaluatedAt) {
    throw new NotesRecoveryFailure({
      kind: "held",
      reason: {
        code: "notes.command-validity-expired",
        validUntil: original.command.recovery.validUntil,
      },
    });
  }
  if (scope.admission.window.incarnation !== original.command.recovery.incarnation) {
    throw new NotesRecoveryFailure({
      kind: "held",
      reason: { code: "notes.continuity-unconfirmed" },
    });
  }
}

async function writeAdmission(tx: Transaction, value: AdmissionWrite): Promise<void> {
  const { original } = value;
  const { requestId, noteId, title, expectedRevision } = original.command;
  await tx.execute(
    "INSERT INTO receipts (id, status, note_id, draft_revision, submitted_title, expected_revision, resolution_of, admission_order, recovery_command) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      requestId,
      "pending-or-unknown",
      noteId,
      value.draftRevision,
      title,
      expectedRevision,
      value.resolutionOf,
      value.order,
      original.format === "legacy" ? null : JSON.stringify(original),
    ],
  );
  await tx.execute(
    "INSERT INTO command_intents (id, schema_version, note_id, expected_revision, title, recovery_incarnation, valid_until) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [
      requestId,
      original.format === "legacy" ? commandSchemaVersion : 2,
      noteId,
      expectedRevision,
      title,
      original.format === "bounded-v2" ? original.command.recovery.incarnation : null,
      original.format === "bounded-v2" ? original.command.recovery.validUntil : null,
    ],
  );
}

async function newRecordedCommand(
  input: NoteDraftAdmission,
  reader: NotesReader,
  expectedRevision: number,
  title: string,
): Promise<RecordedNoteRename> {
  const scope = input.recovery?.current();
  if (scope?.admission.kind === "held") {
    throw recoveryRestrictionFailure(scope.admission.reason);
  }
  const requestId = await input.createRequestId(reader);
  if (!isNoteId(requestId)) {
    throw new Error("Platform request identity is invalid");
  }
  const command = { requestId, noteId: input.noteId, expectedRevision, title };
  return scope?.admission.kind === "open"
    ? { format: "bounded-v2", command: { ...command, recovery: scope.admission.window } }
    : { format: "legacy", command };
}

async function expectedNoteRevision(
  reader: NotesReader,
  noteId: string,
  baseRevision: number,
  last: SubmissionRecord | null,
  resolution: ConflictResolution | null,
): Promise<number | NoteReason> {
  if (resolution === null) {
    return last?.state === "conflict" ? { code: "notes.conflict-changed" } : baseRevision;
  }
  const conflict = await reader.getOptional<{ status: unknown }>(
    "SELECT status FROM receipts WHERE id = ? AND note_id = ?",
    [resolution.requestId, noteId],
  );
  const projection = await readProjection(reader, noteId);
  if (conflict?.status !== "conflict" || projection?.revision !== resolution.observedRevision) {
    return { code: "notes.conflict-changed" };
  }
  return resolution.observedRevision;
}

/** Feature-local admission; native PowerSync remains the only upload/retry owner. */
export async function admitNoteDraft(
  database: CommonPowerSyncDatabase,
  input: NoteDraftAdmission,
  guard: () => NoteReason | null,
): Promise<DraftAdmission> {
  const { version, noteId, draftRevision } = input;
  const resolution = input.resolution ?? null;
  const release = reserveNoteAdmission(database);
  if (release === null) {
    return { kind: "refused", reason: { code: "notes.admission-busy" } };
  }
  try {
    const queue = await inspectNoteQueue(
      database,
      noteId,
      input.recovery !== undefined,
      input.otherCommandTables,
    );
    return await database.writeTransaction(async (tx): Promise<DraftAdmission> => {
      const denied = guard();
      if (denied !== null) {
        return { kind: "refused", reason: denied };
      }
      const existing = await readAdmission(tx, noteId, draftRevision, resolution);
      const afterRead = guard();
      if (afterRead !== null) {
        return { kind: "refused", reason: afterRead };
      }
      if (existing !== null) {
        return { kind: "admitted", requestId: existing, repeated: true };
      }
      const draft = await readDraft(tx, noteId, version);
      if (draft === null) {
        return { kind: "refused", reason: { code: "notes.draft-missing" } };
      }
      if (draft.format > version) {
        return { kind: "refused", reason: { code: "notes.unsupported-version" } };
      }
      if (draft.revision !== draftRevision) {
        return {
          kind: "refused",
          reason: { code: "notes.stale-draft", currentRevision: draft.revision },
        };
      }
      if (queue.reason !== null) {
        return { kind: "refused", reason: queue.reason };
      }
      if (queue.count >= maximumPendingCommands) {
        return { kind: "refused", reason: { code: "notes.queue-capacity" } };
      }
      const last = await readSubmission(tx, noteId);
      if (queue.pending || last?.state === "pending-or-unknown") {
        return { kind: "refused", reason: { code: "notes.pending-command" } };
      }
      const expectedRevision = await expectedNoteRevision(
        tx,
        noteId,
        draft.baseRevision,
        last,
        resolution,
      );
      if (typeof expectedRevision !== "number") {
        return { kind: "refused", reason: expectedRevision };
      }
      if (expectedRevision >= Number.MAX_SAFE_INTEGER) {
        return { kind: "refused", reason: { code: "notes.invalid-input" } };
      }
      const order = await tx.getOptional<{ value: unknown }>(
        "SELECT COALESCE(MAX(admission_order), 0) + 1 AS value FROM receipts WHERE note_id = ?",
        [noteId],
      );
      if (order === null || !isRevision(order.value)) {
        throw new Error("Invalid note admission ordering");
      }
      const beforeWrite = guard();
      if (beforeWrite !== null) {
        return { kind: "refused", reason: beforeWrite };
      }
      const original = await newRecordedCommand(input, tx, expectedRevision, draft.title);
      const afterIdentity = guard();
      if (afterIdentity !== null) {
        return { kind: "refused", reason: afterIdentity };
      }
      await writeAdmission(tx, {
        original,
        draftRevision,
        order: order.value,
        resolutionOf: resolution?.requestId ?? null,
      });
      // Throw inside the transaction if access, scope or the immutable cutoff changed
      // while native writes awaited; both receipt and queue entry roll back.
      assertAdmissionCurrent(input, guard, original);
      return { kind: "admitted", requestId: original.command.requestId, repeated: false };
    });
  } finally {
    release();
  }
}
