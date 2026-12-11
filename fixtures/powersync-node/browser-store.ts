import { PowerSyncDatabase, WASQLiteVFS } from "@powersync/web";
import { createBrowserAccess } from "./browser-access.ts";
import { BrowserFailure, sharedLeaseAllowed } from "./browser-credentials.ts";
import type { CachedLease } from "./browser-credentials.ts";
import type { BrowserAccount } from "./browser-contracts.ts";
import { createNotesSchema } from "./notes.ts";
import { createNotesClient } from "./notes-client.ts";
import type { NotesAccess } from "./notes-client.contracts.ts";
import type { PreparedNotesRecovery } from "./notes-recovery.composition-contracts.ts";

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
