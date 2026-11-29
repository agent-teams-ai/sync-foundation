import { randomUUID } from "node:crypto";
import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";
import { advertisedWindow, checkedNow, retentionFor, validateRecoveryPolicy } from "./notes-recovery.policy.ts";
import { recoveryString } from "./notes-recovery.validation.ts";
import type { NotesAuthorityRecoveryProfile } from "./authority.composition-contracts.ts";
import type { NoteAuthorityRead, NoteOutcomeLookup, NotesRecoveryTestPolicy, RecordedNoteRename } from "./notes-recovery.contracts.ts";

export const legacyNotesTarget = "sync-reference-target";

export interface AuthorityRecovery {
  readonly targetId: string;
  readonly incarnation: string;
  readonly policy: NotesRecoveryTestPolicy;
  readonly now: () => number;
  readonly isOpen: () => boolean;
  readonly activateFreshTarget: () => void;
  readonly close: () => void;
}

export interface AuthorityCommandScope {
  readonly actor: string;
  readonly targetId: string;
  readonly recovery: AuthorityRecovery | null;
  readonly assertAccess: () => void;
}

export interface AuthorityReceiptTiming {
  readonly incarnation: string;
  readonly validUntil: number;
  readonly resultExpiresAt: number;
  readonly reuseDetectionExpiresAt: number;
}

export function createAuthorityRecovery(profile: NotesAuthorityRecoveryProfile | undefined): AuthorityRecovery | null {
  if (profile === undefined) { return null; }
  const targetId = recoveryString(profile.targetId);
  const policy = Object.freeze({ ...profile.policy });
  validateRecoveryPolicy(policy);
  const clock = profile.clock.now.bind(profile.clock);
  let latestTime = 0;
  const now = () => {
    const value = checkedNow(clock);
    // Volatile same-process clock validation, never durable restore evidence.
    // Previously expired commands cannot become live after this process's GC.
    if (value < latestTime) {
      throw new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.invalid-command-window" } });
    }
    latestTime = value;
    return value;
  };
  const incarnation = randomUUID();
  advertisedWindow(incarnation, now(), policy);
  let open = false;
  let activated = false;
  let closed = false;
  return {
    targetId, incarnation, policy, now,
    isOpen: () => open && !closed,
    activateFreshTarget() {
      if (activated || closed) { throw new Error("Fresh TEST Target activation is single-use"); }
      // The TEST composition owns actual fresh Target provisioning. No database
      // absence, restored epoch, credential refresh or HTTP input activates it.
      activated = true;
      open = true;
    },
    close() { closed = true; open = false; },
  };
}

export function inspectAuthorityRecovery(state: AuthorityRecovery | null, actorId: string): NoteAuthorityRead {
  if (state === null) {
    return { kind: "unavailable", reason: { code: "notes.recovery-contract-unavailable" } };
  }
  const checkedAt = state.now();
  return {
    kind: "available", targetId: state.targetId, actorId,
    incarnation: state.incarnation, checkedAt,
    admission: state.isOpen()
      ? { kind: "open", window: advertisedWindow(state.incarnation, checkedAt, state.policy) }
      : { kind: "closed", reason: "continuity-unconfirmed" },
  };
}

/** Receipt absence is meaningful only within this live incarnation's declared horizon. */
export function absentAuthorityOutcome(state: AuthorityRecovery, original: RecordedNoteRename): NoteOutcomeLookup {
  if (original.format === "legacy") {
    return { kind: "continuity-unconfirmed", cause: "legacy-command-unqualified" };
  }
  const { incarnation, validUntil } = original.command.recovery;
  if (incarnation !== state.incarnation) { return { kind: "continuity-unconfirmed", cause: "authority-restarted" }; }
  if (!state.isOpen()) { return { kind: "continuity-unconfirmed", cause: "admission-closed" }; }
  const checkedAt = state.now();
  const maximum = advertisedWindow(state.incarnation, checkedAt, state.policy);
  if (validUntil > maximum.validUntil) {
    return { kind: "refused", reason: { code: "notes.invalid-command-window" } };
  }
  const retention = retentionFor(validUntil, state.policy);
  return checkedAt >= retention.reuseDetectionExpiresAt
    ? { kind: "expired", basis: "history-no-longer-covered", validUntil }
    : { kind: "not-seen", incarnation, checkedAt, coverageThrough: retention.reuseDetectionExpiresAt };
}

/** Called only after retained identity/result checks, and repeated before commit. */
export function admitAuthorityEffect(scope: AuthorityCommandScope, original: RecordedNoteRename): AuthorityReceiptTiming | null {
  scope.assertAccess();
  const state = scope.recovery;
  if (state === null) {
    if (original.format !== "legacy") {
      throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.recovery-contract-unavailable" } });
    }
    return null;
  }
  if (original.format === "legacy") {
    throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.legacy-command-unqualified" } });
  }
  const { incarnation, validUntil } = original.command.recovery;
  if (!state.isOpen() || incarnation !== state.incarnation) {
    throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.continuity-unconfirmed" } });
  }
  const now = state.now();
  if (now >= validUntil) {
    throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.command-validity-expired", validUntil } });
  }
  if (validUntil > advertisedWindow(incarnation, now, state.policy).validUntil) {
    throw new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.invalid-command-window" } });
  }
  return { incarnation, validUntil, ...retentionFor(validUntil, state.policy) };
}

export function requireAuthorityRecovery(state: AuthorityRecovery | null): AuthorityRecovery {
  if (state === null) { throw new Error("This control requires the declared Notes TEST recovery profile"); }
  return state;
}
