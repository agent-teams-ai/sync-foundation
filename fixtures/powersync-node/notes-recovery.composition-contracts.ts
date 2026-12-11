import type { PowerSyncUploadOptions } from "@agent-teams/sync-foundation/powersync";
import type { CommonPowerSyncDatabase, PowerSyncBackendConnector } from "@powersync/common";
import type { NotesAccess } from "./notes-client.contracts.ts";
import type { Outcome } from "./notes-command.contracts.ts";
import type {
  NoteAuthorityRead,
  NoteRecoveryInstant,
  NoteRecoverySelection,
  NoteRetainedOutcome,
  NotesAuthorityRecovery,
  NotesOutcomeRecovery,
  NotesRecoveryScope,
  RecordedNoteRename,
} from "./notes-recovery.contracts.ts";

/** Reference composition contracts only; these are not Sync package exports. */
export interface NotesRecoveryBinding {
  readonly targetId: string;
  readonly actorId: string;
}

/** Captured anew for each owner query, so a late response cannot revoke another generation. */
export interface NotesRecoveryRequestScope {
  readonly session: string | undefined;
  readonly assertCurrent: () => void;
  readonly onAccessDenied: () => void;
}

export type CreateNotesAuthorityRecovery = (
  api: string,
  binding: NotesRecoveryBinding,
  capture: () => NotesRecoveryRequestScope,
) => NotesAuthorityRecovery;

/** The Host supplies the same clock to access and recovery, including TEST advances. */
export interface NotesRecoveryClock {
  readonly now: () => NoteRecoveryInstant;
  readonly scheduleAt: (deadline: NoteRecoveryInstant, changed: () => void) => () => void;
}

export type NotesRecoveryStoreOrigin =
  | { readonly kind: "existing-store" }
  | {
    readonly kind: "created-for-this-open";
    /** Actual creator consumes its one attempt and returns its live first-open fence. */
    readonly beginEstablishment: (
      database: CommonPowerSyncDatabase,
      binding: NotesRecoveryBinding,
    ) => () => void;
  };

export interface NotesRecoveryPreparationOptions {
  readonly binding: NotesRecoveryBinding;
  readonly access: NotesAccess;
  readonly authority: NotesAuthorityRecovery;
  readonly clock: NotesRecoveryClock;
  /** Omission always uses existing custody; missing/corrupt existing data is held. */
  readonly storeOrigin?: NotesRecoveryStoreOrigin;
  /** Explicit operator restore view: cannot establish/renew admission. */
  readonly recoveryOnly?: true;
}

/** Immutable selection/guard captured for one owned native upload pass. */
export interface NotesRecoveryUploadPass {
  readonly submitOriginal: (original: RecordedNoteRename) => Promise<Outcome>;
  readonly selection?: NoteRecoverySelection;
  readonly assertCurrent: () => void;
}

export interface PreparedNotesRecovery extends NotesRecoveryScope, NotesOutcomeRecovery {
  readonly recoveryOnlyBinding?: NotesRecoveryBinding;
  readonly refreshAuthority: () => Promise<NoteAuthorityRead>;
  readonly uploadOptions: (
    pass: NotesRecoveryUploadPass,
  ) => PowerSyncUploadOptions<RecordedNoteRename, NoteRetainedOutcome>;
  /** Fence own work/callbacks; borrowed access/database and queue survive. */
  readonly close: () => Promise<void>;
}

/** Runtime implementation belongs to the subsequent accepted implementation step. */
export type PrepareNotesRecovery = (
  database: CommonPowerSyncDatabase,
  options: NotesRecoveryPreparationOptions,
) => Promise<PreparedNotesRecovery>;

export interface NotesRecoveryConnectorPass {
  readonly prepared: PreparedNotesRecovery;
  readonly selection?: NoteRecoverySelection;
  readonly assertCurrent: () => void;
}

/** Planned A overload; the existing string-session three-argument form stays valid. */
export type CreateNotesRecoveryConnector = (
  api: string,
  currentSession: () => string | undefined,
  onAccessDenied: () => void,
  pass: NotesRecoveryConnectorPass,
) => PowerSyncBackendConnector;

/** Native TEST helper: physical fresh directory plus its exact first-open provenance. */
export interface FreshNotesTestStore {
  readonly filename: string;
  readonly db: CommonPowerSyncDatabase;
  readonly storeOrigin: Extract<NotesRecoveryStoreOrigin, { readonly kind: "created-for-this-open" }>;
  /** Release the acquired initial handle/directory; callers close independently reopened handles first. */
  readonly cleanup: () => Promise<void>;
}

export type CreateFreshNotesTestStore = (
  binding: NotesRecoveryBinding,
  assertCurrent?: () => void,
) => Promise<FreshNotesTestStore>;
