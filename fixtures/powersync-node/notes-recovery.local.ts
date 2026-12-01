import type { CommonPowerSyncDatabase } from "@powersync/common";
import { NotesRecoveryFailure, recoveryContractFailure } from "./notes-recovery.failure.ts";
import { writeNoteReceipt } from "./notes-receipts.ts";
import { decodeNotesCommand, parseNoteOutcomeLookup, parseRecordedNoteRename, parseRetainedNoteOutcome, sameRecordedCommand } from "./notes-recovery.validation.ts";
import type { NotesRecoveryBinding } from "./notes-recovery.composition-contracts.ts";
import type { NoteOutcomeLookup, NoteRecoverySelection, NoteRetainedOutcome, RecordedNoteRename } from "./notes-recovery.contracts.ts";

type Reader = Pick<CommonPowerSyncDatabase, "getOptional">;
interface RecoveryRow { readonly recovery_command: unknown; readonly recovery_receipt: unknown; readonly recovery_lookup: unknown }

export async function readRecoveryRow(reader: Reader, requestId: string): Promise<RecoveryRow | null> {
  return reader.getOptional<RecoveryRow>(
    "SELECT recovery_command, recovery_receipt, recovery_lookup FROM receipts WHERE id = ?", [requestId]);
}

export function parseRecoveryJson(value: unknown): unknown {
  if (typeof value !== "string") { throw recoveryContractFailure(); }
  try { const result: unknown = JSON.parse(value); return result; } catch { throw recoveryContractFailure(); }
}

export function assertReceiptBinding(receipt: NoteRetainedOutcome, original: RecordedNoteRename, binding: NotesRecoveryBinding) {
  if (receipt.request.targetId !== binding.targetId || receipt.request.actorId !== binding.actorId ||
      !sameRecordedCommand(receipt.original, original)) {
    throw new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.request-fingerprint-conflict" } });
  }
}

export async function localNoteReceipt(reader: Reader, original: RecordedNoteRename, binding: NotesRecoveryBinding) {
  const row = await readRecoveryRow(reader, original.command.requestId);
  if (row === null || row.recovery_receipt === null) { return null; }
  const receipt = parseRetainedNoteOutcome(parseRecoveryJson(row.recovery_receipt));
  assertReceiptBinding(receipt, original, binding);
  return receipt;
}

export async function selectedNoteOriginal(database: CommonPowerSyncDatabase, selection: NoteRecoverySelection) {
  const latest = await database.getOptional<{ id: unknown }>(
    "SELECT id FROM receipts WHERE note_id = ? AND draft_revision IS NOT NULL ORDER BY admission_order DESC LIMIT 1", [selection.noteId]);
  if (latest !== null && latest.id !== selection.requestId) {
    throw new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.recovery-selection-changed" } });
  }
  const row = await readRecoveryRow(database, selection.requestId);
  let original: RecordedNoteRename | null = null;
  if (row !== null && row.recovery_command !== null) {
    original = parseRecordedNoteRename(parseRecoveryJson(row.recovery_command));
  } else {
    const batch = await database.getCrudBatch(8);
    const entry = batch?.crud.find((value) => value.table === "command_intents" && value.id === selection.requestId);
    if (entry !== undefined) { original = decodeNotesCommand(entry.id, entry.opData); }
  }
  if (original === null || original.command.requestId !== selection.requestId || original.command.noteId !== selection.noteId) {
    throw new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.recovery-selection-changed" } });
  }
  return original;
}

export async function persistRecoveryLookup(
  database: CommonPowerSyncDatabase, original: RecordedNoteRename, outcome: NoteOutcomeLookup, assertCurrent: () => void,
): Promise<void> {
  if (outcome.kind === "unknown" || outcome.kind === "unavailable") { return; }
  await database.writeTransaction(async (tx) => {
    assertCurrent();
    const previous = await readRecoveryRow(tx, original.command.requestId);
    if (previous !== null && previous.recovery_command !== null &&
        !sameRecordedCommand(parseRecordedNoteRename(parseRecoveryJson(previous.recovery_command)), original)) {
      throw new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.request-fingerprint-conflict" } });
    }
    assertCurrent();
    if (previous === null) {
      await tx.execute("INSERT INTO receipts (id, status, note_id, submitted_title, expected_revision) VALUES (?, 'pending-or-unknown', ?, ?, ?)",
        [original.command.requestId, original.command.noteId, original.command.title, original.command.expectedRevision]);
    }
    if (outcome.kind === "settled") { await writeNoteReceipt(tx, original.command, outcome.receipt.result.status); }
    assertCurrent();
    await tx.execute("UPDATE receipts SET recovery_command = ?, recovery_lookup = ?, recovery_receipt = COALESCE(?, recovery_receipt) WHERE id = ?",
      [JSON.stringify(original), JSON.stringify(outcome), outcome.kind === "settled" ? JSON.stringify(outcome.receipt) : null,
        original.command.requestId]);
  });
}

export async function storedRecoveryLookup(reader: Reader, requestId: string): Promise<NoteOutcomeLookup | null> {
  const row = await readRecoveryRow(reader, requestId);
  if (row === null) { return null; }
  if (row.recovery_receipt !== null) {
    return { kind: "settled", receipt: parseRetainedNoteOutcome(parseRecoveryJson(row.recovery_receipt)) };
  }
  return row.recovery_lookup === null ? null : parseNoteOutcomeLookup(parseRecoveryJson(row.recovery_lookup));
}
