import { assertReceiptBinding } from "./notes-recovery.local.ts";
import { rejectUnsettledOutcome } from "./notes-recovery.lookup.ts";
import { recoveryContractFailure } from "./notes-recovery.failure.ts";
import type { NotesRecoveryBinding } from "./notes-recovery.composition-contracts.ts";
import type { NoteOutcomeLookup, NoteRetainedOutcome, RecordedNoteRename } from "./notes-recovery.contracts.ts";
import type { Outcome } from "./notes-command.contracts.ts";

type NotSeen = Extract<NoteOutcomeLookup, { readonly kind: "not-seen" }>;

interface OriginalDispatch {
  readonly binding: NotesRecoveryBinding;
  readonly assertCurrent: () => void;
  readonly resolveBefore: () => Promise<NoteOutcomeLookup>;
  readonly assertEligible: (previous: NotSeen) => void;
  readonly submitOriginal: (original: RecordedNoteRename) => Promise<Outcome>;
  readonly resolveAfter: () => Promise<NoteOutcomeLookup>;
  readonly retainUnsettled: (outcome: NoteOutcomeLookup) => Promise<void>;
}

/** Same Notes owner protocol for cached and independently durable direct clients.
 * The storage/lifetime owner supplies its own eligibility and custody fences. */
export async function resolveOrSubmitOriginal(
  original: RecordedNoteRename, pass: OriginalDispatch,
): Promise<NoteRetainedOutcome> {
  pass.assertCurrent();
  const previous = await pass.resolveBefore();
  pass.assertCurrent();
  if (previous.kind === "settled") {
    assertReceiptBinding(previous.receipt, original, pass.binding);
    return previous.receipt;
  }
  if (previous.kind !== "not-seen") { return rejectUnsettledOutcome(previous); }
  pass.assertEligible(previous);
  const status = await pass.submitOriginal(original);
  pass.assertCurrent();
  const outcome = await pass.resolveAfter();
  pass.assertCurrent();
  if (outcome.kind !== "settled") {
    await pass.retainUnsettled(outcome);
    return rejectUnsettledOutcome(outcome);
  }
  assertReceiptBinding(outcome.receipt, original, pass.binding);
  if (outcome.receipt.result.status !== status) { throw recoveryContractFailure(); }
  return outcome.receipt;
}
