import type { PowerSyncUploadOptions } from "@agent-teams/sync-foundation/powersync";
import { NotesRecoveryFailure, recoveryContractFailure, recoveryRestrictionFailure } from "./notes-recovery.failure.ts";
import { assertReceiptBinding, persistRecoveryLookup } from "./notes-recovery.local.ts";
import { resolveOriginalNote } from "./notes-recovery.lookup.ts";
import { resolveOrSubmitOriginal } from "./notes-recovery.dispatch.ts";
import { decodeNotesCommand, parseNoteOutcomeLookup } from "./notes-recovery.validation.ts";
import type { NotesRecoveryContext } from "./notes-recovery.scope.ts";
import type { NotesRecoveryUploadPass } from "./notes-recovery.composition-contracts.ts";
import type { NoteRetainedOutcome, RecordedNoteRename } from "./notes-recovery.contracts.ts";

function assertPass(context: NotesRecoveryContext, pass: NotesRecoveryUploadPass): void {
  context.assertStorage();
  try { pass.assertCurrent(); }
  catch (error) {
    if (error instanceof NotesRecoveryFailure) { throw error; }
    throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.scope-closed" } });
  }
}

function assertOriginalEligible(context: NotesRecoveryContext, original: RecordedNoteRename): void {
  const state = context.current();
  if (original.format === "legacy") {
    throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.legacy-command-unqualified" } });
  }
  if (state.evaluatedAt >= original.command.recovery.validUntil) {
    throw new NotesRecoveryFailure({ kind: "held", reason: {
      code: "notes.command-validity-expired", validUntil: original.command.recovery.validUntil,
    } });
  }
  if (state.admission.kind === "held") { throw recoveryRestrictionFailure(state.admission.reason); }
  if (state.admission.window.incarnation !== original.command.recovery.incarnation) {
    throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.continuity-unconfirmed" } });
  }
}

async function submitOriginal(context: NotesRecoveryContext, pass: NotesRecoveryUploadPass, original: RecordedNoteRename) {
  return resolveOrSubmitOriginal(original, {
    binding: context.options.binding,
    assertCurrent: () => { assertPass(context, pass); },
    resolveBefore: () => resolveOriginalNote(context, original),
    assertEligible: () => { assertOriginalEligible(context, original); },
    submitOriginal: (command) => pass.submitOriginal(command),
    resolveAfter: async () => parseNoteOutcomeLookup(await context.options.authority.resolveCommandOutcome(original)),
    async retainUnsettled(outcome) {
      if (outcome.kind === "expired" || outcome.kind === "continuity-unconfirmed") { await context.holdContinuity(); }
      await persistRecoveryLookup(context.database, original, outcome, () => { assertPass(context, pass); });
    },
  });
}

export function recoveryUploadOptions(
  context: NotesRecoveryContext, pass: NotesRecoveryUploadPass,
): PowerSyncUploadOptions<RecordedNoteRename, NoteRetainedOutcome> {
  return {
    table: "command_intents",
    decode(requestId, payload) {
      assertPass(context, pass);
      const original = decodeNotesCommand(requestId, payload);
      if (pass.selection !== undefined && (pass.selection.requestId !== requestId ||
          pass.selection.noteId !== original.command.noteId)) {
        throw new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.recovery-not-head" } });
      }
      return original;
    },
    submit: (original) => context.run(() => submitOriginal(context, pass, original)),
    persistReceipt: (database, original, receipt) => context.run(async () => {
      if (database !== context.database) { throw recoveryContractFailure(); }
      assertPass(context, pass);
      assertReceiptBinding(receipt, original, context.options.binding);
      await persistRecoveryLookup(database, original, { kind: "settled", receipt }, () => { assertPass(context, pass); });
      assertPass(context, pass);
    }),
  };
}
