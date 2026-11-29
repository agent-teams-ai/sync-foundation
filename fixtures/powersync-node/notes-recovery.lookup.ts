import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";
import { assertReceiptBinding, localNoteReceipt, persistRecoveryLookup } from "./notes-recovery.local.ts";
import { parseNoteOutcomeLookup } from "./notes-recovery.validation.ts";
import type { NotesRecoveryContext } from "./notes-recovery.scope.ts";
import type { NoteOutcomeLookup, RecordedNoteRename } from "./notes-recovery.contracts.ts";

export function noteLookupFailure(error: unknown): NoteOutcomeLookup {
  if (error instanceof NotesRecoveryFailure) {
    const value = error.outcome;
    if (value.kind === "unknown" || value.kind === "unavailable") { return value; }
    if (value.kind === "refused" && value.reason.code !== "notes.recovery-not-head" &&
        value.reason.code !== "notes.recovery-busy") { return { kind: "refused", reason: value.reason }; }
  }
  return { kind: "unavailable", reason: { code: "notes.recovery-storage-unavailable" } };
}

export function rejectUnsettledOutcome(outcome: NoteOutcomeLookup): never {
  if (outcome.kind === "unknown" || outcome.kind === "unavailable" || outcome.kind === "refused") {
    throw new NotesRecoveryFailure(outcome);
  }
  if (outcome.kind === "continuity-unconfirmed") {
    throw new NotesRecoveryFailure({ kind: "held", reason: {
      code: outcome.cause === "legacy-command-unqualified" ? "notes.legacy-command-unqualified" : "notes.continuity-unconfirmed",
    } });
  }
  throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.original-result-expired" } });
}

/** Local receipt first. Owner queries may retain facts, never submit/complete a command. */
export async function resolveOriginalNote(context: NotesRecoveryContext, original: RecordedNoteRename): Promise<NoteOutcomeLookup> {
  context.assertStorage();
  const local = await localNoteReceipt(context.database, original, context.options.binding);
  context.assertAccess();
  if (local !== null) { return { kind: "settled", receipt: local }; }
  const authority = await context.refresh();
  context.assertStorage();
  if (authority.kind !== "available") { return authority; }
  const outcome = parseNoteOutcomeLookup(await context.options.authority.resolveCommandOutcome(original));
  context.assertAccess();
  if (outcome.kind === "settled") { assertReceiptBinding(outcome.receipt, original, context.options.binding); }
  if (outcome.kind === "continuity-unconfirmed" || outcome.kind === "expired") { await context.holdContinuity(); }
  await persistRecoveryLookup(context.database, original, outcome, () => { context.assertStorage(); });
  context.assertAccess();
  return outcome;
}
