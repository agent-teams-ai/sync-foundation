import type { NotesClient } from "./notes-client.contracts.ts";
import type { RenameIntent } from "./notes.ts";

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
  readonly error: BrowserIssue | null;
}

/** The reference Host owns lifecycle; its renderer receives feature contracts. */
export interface BrowserFixture {
  readonly ready: Promise<void>;
  readonly state: () => BrowserState;
  readonly subscribe: (changed: (state: BrowserState) => void) => () => void;
  readonly open: (account: BrowserAccount, session: string) => Promise<void>;
  readonly openCached: (account: BrowserAccount) => Promise<void>;
  readonly refreshCredentials: (session: string) => Promise<void>;
  readonly close: () => Promise<void>;
  readonly connect: () => Promise<void>;
  readonly disconnect: () => Promise<void>;
  readonly client: () => NotesClient;
  readonly selectNote: (noteId: string) => void;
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
}
