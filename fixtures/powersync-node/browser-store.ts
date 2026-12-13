import { PowerSyncDatabase, WASQLiteVFS } from "@powersync/web";
import { createBrowserAccess } from "./browser-access.ts";
import { BrowserFailure, sharedLeaseAllowed } from "./browser-credentials.ts";
import type { CachedLease } from "./browser-credentials.ts";
import type { BrowserAccount, BrowserCreatedStore } from "./browser-contracts.ts";
import { createNotesSchema } from "./notes.ts";
import { createNotesClient } from "./notes-client.ts";
import type { NotesAccess } from "./notes-client.contracts.ts";
import type { NotesRecoveryBinding, PreparedNotesRecovery } from "./notes-recovery.composition-contracts.ts";
import type { NotesAuthorityRecovery } from "./notes-recovery.contracts.ts";
import { prepareNotesRecovery } from "./notes-recovery.ts";

interface BrowserStoreOptions {
  readonly account: BrowserAccount;
  readonly target: string;
  readonly version: 1 | 2;
  readonly multiTab: boolean;
  readonly lease: CachedLease;
}

function databaseFilename(target: string, account: BrowserAccount, multiTab: boolean): string {
  return "sync-qualification-" + target + "-" + account + (multiTab ? "-shared.sqlite" : ".sqlite");
}

function lockAdmission<T>(filename: string, work: () => Promise<T>): Promise<T> {
  return navigator.locks.request("sync-notes-admission:" + filename, work);
}

export function sharedAdmission<T>(target: string, account: BrowserAccount, work: () => Promise<T>): Promise<T> {
  return lockAdmission(databaseFilename(target, account, true), work);
}

export function createBrowserStore(input: BrowserStoreOptions) {
  const { account, target, version, multiTab, lease } = input;
  if (multiTab && (typeof SharedWorker !== "function" || !("locks" in navigator))) {
    throw new BrowserFailure("browser.storage-unavailable");
  }
  const filename = databaseFilename(target, account, multiTab);
  const database = new PowerSyncDatabase({
    schema: createNotesSchema(version),
    database: { dbFilename: filename, vfs: WASQLiteVFS.SimpleOpfsVFS, enableMultiTabs: multiTab },
  });
  const access = createBrowserAccess(lease.expiresAt, () => !multiTab || sharedLeaseAllowed(account, target));
  return { database, access, filename };
}

export function createBrowserFeatureClient(database: PowerSyncDatabase, access: NotesAccess, input: {
  readonly version: 1 | 2;
  readonly recovery: PreparedNotesRecovery | undefined;
  readonly multiTab: boolean;
  readonly filename: string;
}) {
  return createNotesClient(database, access, {
    version: input.version,
    ...(input.recovery === undefined ? {} : { recovery: input.recovery }),
    ...(input.multiTab ? { serializeAdmission: (work) => lockAdmission(input.filename, work) } : {}),
  });
}

interface RecoveryOpening {
  readonly database: PowerSyncDatabase;
  readonly binding: NotesRecoveryBinding;
  readonly access: ReturnType<typeof createBrowserAccess>;
  readonly authority: NotesAuthorityRecovery;
  readonly openingFence: () => void;
  readonly createdStore: BrowserCreatedStore | undefined;
  readonly enabled: boolean;
  readonly recoveryOnly: boolean;
}

export async function prepareBrowserRecovery(input: RecoveryOpening) {
  if (!input.enabled) { return; }
  const { database, binding, access, authority, openingFence, createdStore } = input;
  const storeOrigin = createdStore?.({ database, binding, assertCurrent: openingFence });
  // Return ownership before checking the generation in openScope, so its
  // failure path can close the acquired recovery handle.
  return prepareNotesRecovery(database, { binding, access: access.access, authority, clock: access.clock,
    ...(storeOrigin === undefined ? {} : { storeOrigin }),
    ...(input.recoveryOnly ? { recoveryOnly: true as const } : {}) });
}

