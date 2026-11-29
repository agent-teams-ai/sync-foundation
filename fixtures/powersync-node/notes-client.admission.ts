import type { CommonPowerSyncDatabase } from "@powersync/common";
import { commandSchemaVersion, maximumPendingCommands, reserveNoteAdmission } from "./notes.ts";
import { inspectNoteQueue, isRevision, readAdmission, readDraft, readProjection, readSubmission } from "./notes-client.storage.ts";
import type { DraftAdmission, NoteReason } from "./notes-client.contracts.ts";

/** Feature-local admission; native PowerSync remains the only upload/retry owner. */
export async function admitNoteDraft(
  database: CommonPowerSyncDatabase,
  version: 1 | 2,
  noteId: string,
  draftRevision: number,
  guard: () => NoteReason | null,
  resolution: { readonly requestId: string; readonly observedRevision: number } | null = null,
): Promise<DraftAdmission> {
  const release = reserveNoteAdmission(database);
  if (release === null) { return { kind: "refused", reason: { code: "notes.admission-busy" } }; }
  try {
    const queue = await inspectNoteQueue(database, noteId);
    return await database.writeTransaction(async (tx): Promise<DraftAdmission> => {
      const denied = guard();
      if (denied !== null) { return { kind: "refused", reason: denied }; }
      const existing = await readAdmission(tx, noteId, draftRevision, resolution);
      const afterRead = guard();
      if (afterRead !== null) { return { kind: "refused", reason: afterRead }; }
      if (existing !== null) { return { kind: "admitted", requestId: existing, repeated: true }; }
      const draft = await readDraft(tx, noteId, version);
      if (draft === null) { return { kind: "refused", reason: { code: "notes.draft-missing" } }; }
      if (draft.format > version) { return { kind: "refused", reason: { code: "notes.unsupported-version" } }; }
      if (draft.revision !== draftRevision) {
        return { kind: "refused", reason: { code: "notes.stale-draft", currentRevision: draft.revision } };
      }
      if (queue.reason !== null) { return { kind: "refused", reason: queue.reason }; }
      if (queue.count >= maximumPendingCommands) {
        return { kind: "refused", reason: { code: "notes.queue-capacity" } };
      }
      const last = await readSubmission(tx, noteId);
      if (queue.pending || last?.state === "pending-or-unknown") {
        return { kind: "refused", reason: { code: "notes.pending-command" } };
      }
      let expectedRevision = draft.baseRevision;
      if (resolution !== null) {
        const conflict = await tx.getOptional<{ status: unknown }>(
          "SELECT status FROM receipts WHERE id = ? AND note_id = ?", [resolution.requestId, noteId]);
        const projection = await readProjection(tx, noteId);
        if (conflict?.status !== "conflict" || projection?.revision !== resolution.observedRevision) {
          return { kind: "refused", reason: { code: "notes.conflict-changed" } };
        }
        expectedRevision = resolution.observedRevision;
      } else if (last?.state === "conflict") {
        return { kind: "refused", reason: { code: "notes.conflict-changed" } };
      }
      if (expectedRevision >= Number.MAX_SAFE_INTEGER) {
        return { kind: "refused", reason: { code: "notes.invalid-input" } };
      }
      const order = await tx.getOptional<{ value: unknown }>(
        "SELECT COALESCE(MAX(admission_order), 0) + 1 AS value FROM receipts WHERE note_id = ?", [noteId]);
      if (order === null || !isRevision(order.value)) { throw new Error("Invalid note admission ordering"); }
      const beforeWrite = guard();
      if (beforeWrite !== null) { return { kind: "refused", reason: beforeWrite }; }
      const requestId = globalThis.crypto.randomUUID();
      await tx.execute(
        "INSERT INTO receipts (id, status, note_id, draft_revision, submitted_title, expected_revision, resolution_of, admission_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [requestId, "pending-or-unknown", noteId, draftRevision, draft.title, expectedRevision, resolution?.requestId ?? null, order.value]);
      await tx.execute(
        "INSERT INTO command_intents (id, schema_version, note_id, expected_revision, title) VALUES (?, ?, ?, ?, ?)",
        [requestId, commandSchemaVersion, noteId, expectedRevision, draft.title]);
      return { kind: "admitted", requestId, repeated: false };
    });
  } finally {
    release();
  }
}
