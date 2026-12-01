import type { Transaction } from "@powersync/common";
import type { Outcome, RenameIntent } from "./notes-command.contracts.ts";

/** Shared by the legacy and bounded Notes uploader; admission metadata survives. */
export async function writeNoteReceipt(tx: Transaction, intent: RenameIntent, status: Outcome): Promise<void> {
  const existing = await tx.getOptional<{ id: string }>("SELECT id FROM receipts WHERE id = ?", [intent.requestId]);
  // This owner command performs one successful CAS increment. Its accepted
  // revision is exactly the immutable expected revision plus one; this is
  // not a generic rule for another product's receipt or Operation identity.
  const acceptedRevision = status === "committed" ? intent.expectedRevision + 1 : null;
  if (existing === null) {
    await tx.execute(
      "INSERT INTO receipts (id, status, conflict_title, note_id, submitted_title, expected_revision, accepted_revision) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [intent.requestId, status, status === "conflict" ? intent.title : null,
        intent.noteId, intent.title, intent.expectedRevision, acceptedRevision],
    );
  } else {
    await tx.execute("UPDATE receipts SET status = ?, conflict_title = ?, accepted_revision = ? WHERE id = ?",
      [status, status === "conflict" ? intent.title : null, acceptedRevision, intent.requestId]);
  }
}
