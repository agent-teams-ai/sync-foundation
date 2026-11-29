import type { NoteRecoveryRestrictionReason, NoteRecoveryResume } from "./notes-recovery.contracts.ts";

export type NoteRecoveryFailureOutcome = Exclude<NoteRecoveryResume, { readonly kind: "completed" }>;

/** Typed feature refusal; never a terminal business result or native completion. */
export class NotesRecoveryFailure extends Error {
  readonly outcome: NoteRecoveryFailureOutcome;
  constructor(outcome: NoteRecoveryFailureOutcome) {
    super("Original Notes command remains pending");
    this.name = "NotesRecoveryFailure";
    this.outcome = outcome;
  }
}

export function recoveryContractFailure(): NotesRecoveryFailure {
  return new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.recovery-contract-unavailable" } });
}

/** Preserve the contract's outcome kind when an observed restriction fences a call. */
export function recoveryRestrictionFailure(reason: NoteRecoveryRestrictionReason): NotesRecoveryFailure {
  switch (reason.code) {
    case "notes.recovery-transport-unavailable": return new NotesRecoveryFailure({ kind: "unknown", reason });
    case "notes.recovery-storage-unavailable":
    case "notes.recovery-contract-unavailable":
    case "notes.credentials-unavailable":
    case "notes.access-expired":
    case "notes.scope-closed": return new NotesRecoveryFailure({ kind: "unavailable", reason });
    case "notes.request-fingerprint-conflict":
    case "notes.invalid-command-window":
    case "notes.recovery-selection-changed":
    case "notes.recovery-not-head":
    case "notes.recovery-busy": return new NotesRecoveryFailure({ kind: "refused", reason });
    case "notes.command-validity-expired":
    case "notes.continuity-unconfirmed":
    case "notes.legacy-command-unqualified":
    case "notes.original-result-expired": return new NotesRecoveryFailure({ kind: "held", reason });
  }
}
