import type { Outcome, RenameIntent } from "./notes-command.contracts.ts";

/** Notes-owned TEST recovery contracts; runtime qualification is a separate step. */
/** Safe integer UTC milliseconds in this Notes reference, not Work ExactInstant. */
export type NoteRecoveryInstant = number;

export interface NoteRequestRef {
  readonly targetId: string;
  readonly actorId: string;
  /** Selected by the Notes receiver, never caller-selected authority. */
  readonly descriptor: "notes.rename.v1";
  readonly requestId: string;
}

export interface NoteCommandWindow {
  readonly incarnation: string;
  /** Advisory owner cutoff, copied exactly and never renewed on a queued command. */
  readonly validUntil: NoteRecoveryInstant;
}

export type RecordedNoteRename =
  | { readonly format: "legacy"; readonly command: RenameIntent }
  | {
    readonly format: "bounded-v2";
    readonly command: RenameIntent & { readonly recovery: NoteCommandWindow };
  };

export type NoteRecoveryUnknownReason =
  { readonly code: "notes.recovery-transport-unavailable" };

export type NoteRecoveryUnavailableReason =
  | { readonly code: "notes.recovery-storage-unavailable" }
  | { readonly code: "notes.recovery-contract-unavailable" }
  | { readonly code: "notes.credentials-unavailable" }
  | { readonly code: "notes.access-expired" }
  | { readonly code: "notes.scope-closed" };

/** These are recovery refusals, not terminal business rejection of the command. */
export type NoteResolutionRefusalReason =
  | { readonly code: "notes.request-fingerprint-conflict" }
  | { readonly code: "notes.invalid-command-window" }
  | { readonly code: "notes.recovery-selection-changed" };

export type NoteResumeRefusalReason = NoteResolutionRefusalReason
  | { readonly code: "notes.recovery-not-head" }
  | { readonly code: "notes.recovery-busy" };

export type NoteRecoveryHoldReason =
  | { readonly code: "notes.continuity-unconfirmed" }
  | { readonly code: "notes.legacy-command-unqualified" }
  | { readonly code: "notes.command-validity-expired"; readonly validUntil: NoteRecoveryInstant }
  | { readonly code: "notes.original-result-expired" };

/** A rendered restriction can summarize failures without changing their outcome kind. */
export type NoteRecoveryRestrictionReason = NoteRecoveryHoldReason
  | NoteRecoveryUnknownReason
  | NoteRecoveryUnavailableReason
  | NoteResumeRefusalReason;

export type NoteAuthorityRead =
  | {
    readonly kind: "available";
    readonly targetId: string;
    readonly actorId: string;
    readonly incarnation: string;
    readonly checkedAt: NoteRecoveryInstant;
    readonly admission:
      | { readonly kind: "open"; readonly window: NoteCommandWindow }
      | { readonly kind: "closed"; readonly reason: "continuity-unconfirmed" };
  }
  | { readonly kind: "unknown"; readonly reason: NoteRecoveryUnknownReason }
  | { readonly kind: "unavailable"; readonly reason: NoteRecoveryUnavailableReason };

/** Positive receipt custody is distinct from the current owner's continuity. */
export interface NoteRetainedOutcome {
  readonly request: NoteRequestRef;
  /** Full retained binding, not a reconstruction from the currently selected ID. */
  readonly original: RecordedNoteRename;
  readonly result:
    | { readonly status: Extract<Outcome, "committed">; readonly acceptedRevision: number }
    | { readonly status: Exclude<Outcome, "committed"> };
  readonly retention:
    | { readonly kind: "legacy-unqualified" }
    | {
      readonly kind: "bounded";
      readonly resultExpiresAt: NoteRecoveryInstant;
      readonly reuseDetectionExpiresAt: NoteRecoveryInstant;
    };
}

export type NoteOutcomeLookup =
  | { readonly kind: "settled"; readonly receipt: NoteRetainedOutcome }
  | {
    readonly kind: "expired";
    readonly basis: "retained-reuse-guard" | "history-no-longer-covered";
    readonly validUntil: NoteRecoveryInstant;
  }
  | {
    readonly kind: "not-seen";
    readonly incarnation: string;
    readonly checkedAt: NoteRecoveryInstant;
    /** Bounds the absence observation; this does not exclude an in-flight commit. */
    readonly coverageThrough: NoteRecoveryInstant;
  }
  | {
    readonly kind: "continuity-unconfirmed";
    readonly cause: "authority-restarted" | "admission-closed" | "legacy-command-unqualified";
  }
  | { readonly kind: "unknown"; readonly reason: NoteRecoveryUnknownReason }
  | { readonly kind: "unavailable"; readonly reason: NoteRecoveryUnavailableReason }
  | { readonly kind: "refused"; readonly reason: NoteResolutionRefusalReason };

/** Bound to one verified Target/actor at Host composition. No per-call rebinding. */
export interface NotesAuthorityRecovery {
  readonly inspectAuthority: () => Promise<NoteAuthorityRead>;
  /** Read-only lookup of the exact original semantic command; does not submit. */
  readonly resolveCommandOutcome: (original: RecordedNoteRename) => Promise<NoteOutcomeLookup>;
}

/** Present on the scope/NoteView even without any current submission or queue head. */
export interface NotesScopeRecoveryView {
  /** One current Host-clock sample; original deadlines never use a renewed window. */
  readonly evaluatedAt: NoteRecoveryInstant;
  readonly authority:
    | { readonly kind: "verified-current"; readonly incarnation: string; readonly checkedAt: NoteRecoveryInstant }
    | { readonly kind: "last-known"; readonly incarnation: string; readonly checkedAt: NoteRecoveryInstant }
    | { readonly kind: "unconfirmed" }
    | { readonly kind: "not-checked" };
  /** Identifies prior qualification, not current freshness or proof of no restart. */
  readonly projectionContinuity: "last-qualified-incarnation" | "unconfirmed";
  readonly admission:
    | {
      readonly kind: "open";
      readonly basis: "verified-current" | "last-known";
      readonly window: NoteCommandWindow;
    }
    | { readonly kind: "held"; readonly reason: NoteRecoveryRestrictionReason };
}

/** Narrow headless port; hydration/storage/clock implementations remain in composition. */
export interface NotesRecoveryScope {
  readonly current: () => NotesScopeRecoveryView;
  readonly subscribe: (changed: () => void) => () => void;
}

/** Per-command fact on NoteView, separate from its persistent scope recovery fact. */
export interface NoteRecoveryView {
  readonly requestId: string;
  readonly commandValidity:
    | { readonly kind: "bounded"; readonly validUntil: NoteRecoveryInstant }
    | { readonly kind: "legacy-unqualified" };
  readonly outcome: NoteOutcomeLookup | { readonly kind: "not-checked" };
  readonly dispatch:
    | { readonly kind: "receipt-only"; readonly source: "local-durable-receipt" | "authority-receipt" }
    | { readonly kind: "original-command-eligible" }
    | { readonly kind: "held"; readonly reason: NoteRecoveryRestrictionReason };
  readonly actions: readonly ("check-original-outcome" | "resume-original-submission")[];
}

export interface NoteRecoverySelection {
  readonly noteId: string;
  readonly requestId: string;
}

/** Added to existing NoteView; scopeRecovery is also added to existing Host state. */
export interface NotesRecoveryViewFields {
  /** Null only for the separately named legacy profile, never for A with an empty FIFO. */
  readonly scopeRecovery: NotesScopeRecoveryView | null;
  readonly commandRecovery: NoteRecoveryView | null;
}

/** Proposed addition to NotesClient; existing save/submit/resolveConflict stay. */
export interface NotesOutcomeRecovery {
  /** Reads/records original-outcome evidence; never invokes upload or completion. */
  readonly resolveCommandOutcome: (input: NoteRecoverySelection) => Promise<NoteOutcomeLookup>;
}

/** Consumed by existing NotesClient's optional explicit recovery binding. */
export type NotesRecoveryFeature = NotesRecoveryScope & NotesOutcomeRecovery & {
  /** Only the explicit recovery-only Host supplies this fixed receipt binding. */
  readonly recoveryOnlyBinding?: { readonly targetId: string; readonly actorId: string };
};

export type NoteRecoveryResume =
  | { readonly kind: "completed"; readonly receipt: NoteRetainedOutcome }
  | { readonly kind: "held"; readonly reason: NoteRecoveryHoldReason }
  | { readonly kind: "unknown"; readonly reason: NoteRecoveryUnknownReason }
  | { readonly kind: "unavailable"; readonly reason: NoteRecoveryUnavailableReason }
  | { readonly kind: "refused"; readonly reason: NoteResumeRefusalReason };

export type NoteRecoveryConnect =
  /** The native connection was requested; actual connected status remains engine-owned. */
  | { readonly kind: "started" }
  | { readonly kind: "recovery-only"; readonly scope: NotesScopeRecoveryView }
  | { readonly kind: "unknown"; readonly reason: NoteRecoveryUnknownReason }
  | { readonly kind: "unavailable"; readonly reason: NoteRecoveryUnavailableReason }
  | { readonly kind: "refused"; readonly reason: { readonly code: "notes.recovery-busy" } };

/** Addition to the existing reference Host, not to the Sync Foundation package. */
export interface NotesRecoveryHost {
  readonly recoveryState: () => NotesScopeRecoveryView;
  /** Existing Connect action: refresh access/owner, then request native connect only if eligible. */
  readonly connect: () => Promise<NoteRecoveryConnect>;
  /** One awaited pass through its existing uploader; no loop or alternate queue. */
  readonly resumeOriginalSubmission: (input: NoteRecoverySelection) => Promise<NoteRecoveryResume>;
}

/** Required TEST composition input; no production or implicit default durations. */
export interface NotesRecoveryTestPolicy {
  /** M > 0; newly advertised D = checkedNow + M. All additions are checked. */
  readonly maximumCommandValidityMs: number;
  /** R = D + fullResultGraceMs. Full-result lookup expires when now >= R. */
  readonly fullResultGraceMs: number;
  readonly maximumClockSkewMs: number;
  /** G = max(R, D + maximumClockSkewMs + recoveryGraceMs); GC when now >= G. */
  readonly recoveryGraceMs: number;
}
