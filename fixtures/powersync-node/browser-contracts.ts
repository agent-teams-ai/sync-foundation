import type { NotesClient } from "./notes-client.contracts.ts";
import type { RenameIntent } from "./notes.ts";
import type { CommonPowerSyncDatabase } from "@powersync/common";
import type { NotesRecoveryBinding, NotesRecoveryStoreOrigin } from "./notes-recovery.composition-contracts.ts";
import type { NoteRecoveryConnect, NoteRecoveryResume, NoteRecoverySelection, NotesScopeRecoveryView } from "./notes-recovery.contracts.ts";

export type BrowserAccount = "owner" | "other";

export type BrowserIssue = "browser.credentials-unavailable" | "browser.access-denied"
  | "browser.scope-mismatch" | "browser.cached-scope-unavailable" | "browser.storage-unavailable"
  | "browser.assets-unavailable" | "browser.update-unavailable" | "browser.close-failed";

export interface BrowserState {
  readonly version: 1 | 2;
  readonly account: BrowserAccount | null;
  readonly noteId: string | null;
  readonly connected: boolean;
  readonly hasSession: boolean;
  readonly assetsReady: boolean;
  readonly updateAvailable: boolean;
  readonly accessAllowed: boolean;
  readonly closeState: "idle" | "pending" | "retryable";
  readonly scopeRecovery: NotesScopeRecoveryView | null;
  readonly error: BrowserIssue | null;
}

/** Only the harness that created the actual new profile supplies this first-open closure. */
export type BrowserCreatedStore = (owned: {
  readonly database: CommonPowerSyncDatabase;
  readonly binding: NotesRecoveryBinding;
  readonly assertCurrent: () => void;
}) => NotesRecoveryStoreOrigin;

/** The reference Host owns lifecycle; its renderer receives feature contracts. */
export interface BrowserFixture {
  readonly ready: Promise<void>;
  readonly state: () => BrowserState;
  readonly subscribe: (changed: (state: BrowserState) => void) => () => void;
  readonly open: (account: BrowserAccount, session: string, createdStore?: BrowserCreatedStore) => Promise<void>;
  readonly openCached: (account: BrowserAccount) => Promise<void>;
  readonly refreshCredentials: (session: string) => Promise<void>;
  readonly close: () => Promise<void>;
  readonly connect: () => Promise<NoteRecoveryConnect>;
  readonly disconnect: () => Promise<void>;
  readonly client: () => NotesClient;
  readonly selectNote: (noteId: string | null) => void;
  readonly resumeOriginalSubmission: (selection: NoteRecoverySelection) => Promise<NoteRecoveryResume>;
  readonly checkForUpdate: () => Promise<void>;
  readonly applyUpdate: () => Promise<void>;
  readonly advanceClock: (milliseconds: number) => void;
  // Native diagnostics are used only by the independent replication oracle.
  readonly enqueue: (intent: RenameIntent) => Promise<void>;
  readonly notes: () => Promise<readonly { id: string; title: string; revision: number }[]>;
  readonly receipts: () => Promise<readonly { id: string; status: string }[]>;
  readonly pending: () => Promise<boolean>;
  readonly queuedCommand: () => Promise<unknown>;
  readonly setStorageReadOnly: (enabled: boolean) => Promise<void>;
  readonly rejectNextClose: () => void;
  /** Test setup from actual owner rows; this is not replicated delivery. */
  readonly prepareProjection: (rows: readonly { readonly id: string; readonly title: string; readonly revision: number }[]) => Promise<void>;
  /** Fault qualification only; never exposed as a user recovery action. */
  readonly damageRecoveryCustody: (kind: "missing" | "corrupt") => Promise<void>;
}
