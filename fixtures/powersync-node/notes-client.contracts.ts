import type { NoteRecoveryRestrictionReason, NotesOutcomeRecovery, NotesRecoveryViewFields } from "./notes-recovery.contracts.ts";

/** Reference feature contracts; these are not Sync Foundation package exports. */
export type NoteAction = "read" | "edit" | "submit" | "review-conflict" | "export";

export type NoteReason =
  | { readonly code: "notes.stale-draft"; readonly currentRevision: number }
  | { readonly code: "notes.pending-command" }
  | { readonly code: "notes.admission-busy" }
  | { readonly code: "notes.queue-capacity" }
  | { readonly code: "notes.draft-capacity" }
  | { readonly code: "notes.unsupported-version" }
  | { readonly code: "notes.storage-unavailable" }
  | { readonly code: "notes.access-expired" }
  | { readonly code: "notes.scope-closed" }
  | { readonly code: "notes.invalid-input" }
  | { readonly code: "notes.projection-unavailable" }
  | { readonly code: "notes.draft-missing" }
  | { readonly code: "notes.conflict-changed" }
  | NoteRecoveryRestrictionReason;

/** A missing projection is unobserved data, not proof of deletion. */
export interface NoteView extends NotesRecoveryViewFields {
  readonly noteId: string;
  readonly projection: { readonly title: string; readonly revision: number } | null;
  readonly draft: {
    readonly title: string;
    readonly revision: number;
    readonly baseRevision: number;
    readonly annotation: string | null;
  } | null;
  readonly submission: {
    readonly requestId: string;
    readonly draftRevision: number;
    readonly title: string;
    readonly expectedRevision: number;
    readonly state: "pending-or-unknown" | "committed" | "conflict" | "denied";
    readonly observation: "not-observed" | "observed";
  } | null;
  /** Current actionable restriction without hiding authorized recoverable work. */
  readonly reason: NoteReason | null;
  readonly actions: readonly NoteAction[];
}

export type NoteRead =
  | { readonly kind: "available"; readonly value: NoteView }
  | { readonly kind: "unavailable"; readonly reason: NoteReason };

export type DraftSave =
  | { readonly kind: "saved"; readonly revision: number }
  | { readonly kind: "refused"; readonly reason: NoteReason };

/** Admission confirms the native durable queue, not remote acceptance. */
export type DraftAdmission =
  | { readonly kind: "admitted"; readonly requestId: string; readonly repeated: boolean }
  | { readonly kind: "refused"; readonly reason: NoteReason };

export interface NotesClient extends NotesOutcomeRecovery {
  readonly read: (noteId: string) => Promise<NoteRead>;
  readonly watch: (noteId: string, changed: (value: NoteRead) => void) => { readonly close: () => Promise<void> };
  readonly saveDraft: (input: {
    readonly noteId: string;
    readonly title: string;
    /** Zero is accepted only when no draft exists. */
    readonly expectedDraftRevision: number;
  }) => Promise<DraftSave>;
  readonly submitDraft: (input: { readonly noteId: string; readonly draftRevision: number }) => Promise<DraftAdmission>;
  readonly resolveConflict: (input: {
    readonly noteId: string;
    readonly requestId: string;
    readonly draftRevision: number;
    readonly observedRevision: number;
  }) => Promise<DraftAdmission>;
  readonly exportDraft: (noteId: string) => Promise<
    | { readonly kind: "exported"; readonly format: "notes-draft-v1"; readonly text: string }
    | { readonly kind: "refused"; readonly reason: NoteReason }
  >;
  /** Seal this feature and fence its callbacks; borrowed storage survives. */
  readonly close: () => Promise<void>;
}

/** The Host owns the fixed scope, clock and finite expiry notification. */
export interface NotesAccess {
  readonly current: () => { readonly kind: "allowed"; readonly expiresAt: number }
    | { readonly kind: "denied" };
  readonly subscribe: (changed: () => void) => () => void;
}
