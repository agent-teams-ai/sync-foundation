import type { RequestListener } from "node:http";
import type { Pool } from "pg";
import type { NoteRecoveryInstant, NotesRecoveryTestPolicy } from "./notes-recovery.contracts.ts";
import type { NotesAccess } from "./notes-client.contracts.ts";
import type { NotesDirectReadAccess } from "./notes-direct-read.contracts.ts";

/** TEST owner profile only; application command/retention time is explicitly supplied. */
export interface NotesAuthorityRecoveryProfile {
  readonly targetId: string;
  readonly clock: { readonly now: () => NoteRecoveryInstant };
  readonly policy: NotesRecoveryTestPolicy;
}

/** Optional fixed principal gate for the independent Identity reference. */
export interface NotesAuthorityAccessGate {
  readonly actorId: "fixture-owner" | "fixture-other";
  readonly access: NotesAccess;
}

export interface NotesAuthorityOptions {
  readonly accessGate?: NotesAuthorityAccessGate;
  /** A full-stream reference Target is fixed by its owning application. */
  readonly targetId?: string;
  /** Omission retains the separately qualified legacy reference behavior. */
  readonly recovery?: NotesAuthorityRecoveryProfile;
}

export interface NotesAuthorityCollection {
  readonly compacted: number;
  readonly removed: number;
}

/** Disposable server controls are never HTTP recovery endpoints or Sync SDK exports. */
export interface NotesAuthorityTestHandle {
  readonly api: string;
  /** The same authenticated receiver can be mounted by the owning browser Host. */
  readonly handleRequest: RequestListener;
  readonly session: string;
  readonly otherSession: string;
  readonly readAccess: (identity: string) => NotesDirectReadAccess;
  readonly attempts: ReadonlyMap<string, number>;
  readonly incarnation: string | null;
  readonly setSessionAccess: (
    identity: string,
    access: { readonly allowed: boolean; readonly expiresAt?: number },
  ) => void;
  readonly rotateSession: (account: "owner" | "other") => string;
  /** A starts closed. Only explicit known-fresh TEST Target setup may call this once. */
  readonly activateFreshTarget: () => void;
  /** A-only; compact full results and collect eligible guards using the declared clock. */
  readonly collectReceipts: () => Promise<NotesAuthorityCollection>;
  /** Rearm the existing post-commit response-loss fixture; never changes a receipt. */
  readonly loseNextAcknowledgement: () => void;
  readonly close: () => Promise<void>;
}

/** Existing server factory gains one optional A composition input. */
export type StartNotesAuthority = (
  pool: Pool,
  endpoint: string,
  signingKey: Uint8Array,
  options?: NotesAuthorityOptions,
) => Promise<NotesAuthorityTestHandle>;
