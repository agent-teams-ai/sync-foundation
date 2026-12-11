import type { PowerSyncDatabase } from "@powersync/web";
import { createBrowserStore, createBrowserFeatureClient, sharedAdmission } from "./browser-store.ts";
import { createBrowserShell } from "./browser-shell.ts";
import { createBrowserAccess } from "./browser-access.ts";
import { actorOf, BrowserFailure, cachedLease, fetchCredentials, invalidateLease, noteKey, rememberedAccount, rememberLease, sharedLeaseAllowed, watchLeaseInvalidation, leaseSnapshot } from "./browser-credentials.ts";
import type { CachedLease } from "./browser-credentials.ts";
import { mountBrowserUi } from "./browser-ui.ts";
import { connector, enqueue } from "./notes.ts";
import { prepareNotesRecovery } from "./notes-recovery.ts";
import { createNotesAuthorityRecovery } from "./notes-recovery.transport.ts";
import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";
import { pauseBrowserUploads, requestBrowserDisconnect, resumeBrowserSubmission, trackBrowserUpload } from "./browser-upload.ts";
import type { BrowserUploadScope } from "./browser-upload.ts";
import type { NotesRecoveryBinding, PreparedNotesRecovery } from "./notes-recovery.composition-contracts.ts";
import type { NotesAuthorityRecovery } from "./notes-recovery.contracts.ts";
import type { NoteRecoveryConnect, NoteRecoverySelection } from "./notes-recovery.contracts.ts";
import type { PowerSyncBackendConnector } from "@powersync/common";
import type { BrowserAccount, BrowserCreatedStore, BrowserFixture, BrowserIssue, BrowserState } from "./browser-contracts.ts";
import type { NotesClient } from "./notes-client.contracts.ts";

export type { BrowserFixture } from "./browser-contracts.ts";

declare const syncReferenceBuildVersion: 1 | 2;
declare const syncReferenceTargetId: string;
declare const syncReferenceRetentionEnabled: boolean;
declare const syncReferenceDiagnosticsEnabled: boolean;
declare const syncReferenceMultiTabEnabled: boolean;
const multiTab = syncReferenceMultiTabEnabled;
const version = syncReferenceBuildVersion;
const target = syncReferenceTargetId;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

interface OpenScope extends BrowserUploadScope {
  readonly account: BrowserAccount;
  readonly database: PowerSyncDatabase;
  readonly notes: NotesClient;
  readonly access: ReturnType<typeof createBrowserAccess>;
  readonly stopStatus: () => void;
  readonly stopAccess: () => void;
  readonly stopRecovery: () => void;
  session: string | undefined;
  noteId: string | null;
  credentialGeneration: number;
  closing: boolean;
  closePromise: Promise<void> | undefined;
  remainingCleanup: Set<() => Promise<void> | void> | undefined;
}

/** Failed preparation can own a database before any feature client exists. */
interface FailedOpeningScope {
  readonly database: PowerSyncDatabase;
  closing: true;
  closePromise: Promise<void> | undefined;
  readonly remainingCleanup: Set<() => Promise<void> | void>;
}

let scope: OpenScope | FailedOpeningScope | undefined;
let opening = false;
let openingGeneration = 0;
let error: BrowserIssue | null = null;
const listeners = new Set<(state: BrowserState) => void>();

function current(): OpenScope {
  if (scope === undefined || scope.closing) { throw new Error("Reference scope is not open"); }
  return scope;
}

function state(): BrowserState {
  const visible = scope?.closing === true ? undefined : scope;
  return {
    version,
    account: visible?.account ?? null,
    noteId: visible?.noteId ?? null,
    connected: visible?.database.currentStatus.connected ?? false,
    hasSession: visible?.session !== undefined,
    ...shell.state(),
    accessAllowed: visible?.access.access.current().kind === "allowed",
    closeState: scope?.closing !== true ? "idle" : scope.closePromise === undefined ? "retryable" : "pending",
    scopeRecovery: visible?.recovery?.current() ?? null,
    error,
  };
}

function notify() { for (const listener of listeners) { listener(state()); } }

function fail(code: BrowserIssue): never {
  error = code;
  notify();
  throw new BrowserFailure(code);
}

function beginOpening(): number {
  if (scope !== undefined || opening) { throw new Error("Close the current scope before opening another"); }
  opening = true;
  return ++openingGeneration;
}

function ownsOpening(generation: number): boolean {
  return opening && scope === undefined && openingGeneration === generation;
}

function reportOpeningFailure(account: BrowserAccount, generation: number, failure: unknown) {
  if (!ownsOpening(generation) || !(failure instanceof BrowserFailure)) { return; }
  error = failure.code;
  if (failure.code === "browser.access-denied") { invalidateLease(account, target); }
  notify();
}

function assertRecoveryCurrent(owned: OpenScope, generation: number) {
  if (!ownsCredentials(owned, generation)) {
    throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.scope-closed" } });
  }
  if (owned.access.access.current().kind !== "allowed") {
    throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.access-expired" } });
  }
}

function recoveryChanged(owned: OpenScope) {
  if (scope !== owned || owned.closing) { return; }
  notify();
  if (owned.recovery?.current().admission.kind === "held") {
    void requestBrowserDisconnect(owned).catch(() => {
      if (scope === owned && !owned.closing) { error = "browser.storage-unavailable"; notify(); }
    });
  }
}

function failedOpeningScope(database: PowerSyncDatabase, access: ReturnType<typeof createBrowserAccess>,
  notes: NotesClient | undefined, recovery: PreparedNotesRecovery | undefined,
  subscriptions: readonly ((() => void) | undefined)[]): FailedOpeningScope {
  const cleanup = new Set<() => Promise<void> | void>();
  if (notes !== undefined) { cleanup.add(() => notes.close()); }
  for (const stop of subscriptions) { if (stop !== undefined) { cleanup.add(stop); } }
  if (recovery !== undefined) { cleanup.add(() => recovery.close()); }
  cleanup.add(() => { access.close(); });
  return { database, closing: true, closePromise: undefined, remainingCleanup: cleanup };
}

interface RecoveryOpening {
  readonly database: PowerSyncDatabase;
  readonly binding: NotesRecoveryBinding;
  readonly access: ReturnType<typeof createBrowserAccess>;
  readonly authority: NotesAuthorityRecovery;
  readonly openingFence: () => void;
  readonly createdStore: BrowserCreatedStore | undefined;
}

async function prepareBrowserRecovery(input: RecoveryOpening) {
  if (!syncReferenceRetentionEnabled) { return undefined; }
  const { database, binding, access, authority, openingFence, createdStore } = input;
  const storeOrigin = createdStore?.({ database, binding, assertCurrent: openingFence });
  const recovery = await prepareNotesRecovery(database, { binding, access: access.access, authority, clock: access.clock,
    ...(storeOrigin === undefined ? {} : { storeOrigin }) });
  // Return ownership before checking the generation in openScope, so its
  // failure path can close the acquired recovery handle.
  return recovery;
}

function assertPreparedScope(generation: number, access: ReturnType<typeof createBrowserAccess>) {
  if (!ownsOpening(generation)) { throw new Error("Opening scope was closed"); }
  if (syncReferenceRetentionEnabled && error === "browser.access-denied" && access.access.current().kind !== "allowed") {
    throw new BrowserFailure("browser.access-denied");
  }
}

function rememberOpeningLease(account: BrowserAccount, lease: CachedLease) {
  if (!multiTab) { rememberLease(account, lease); }
}

function observeSharedLease(owned: OpenScope) {
  if (!multiTab) { return () => {}; }
  const stop = watchLeaseInvalidation(owned.account, target, () => {
    if (scope === owned && !owned.closing) { sealRevokedScope(owned); }
  });
  if (!sharedLeaseAllowed(owned.account, target)) { sealRevokedScope(owned); }
  return stop;
}

async function openScope(account: BrowserAccount, lease: CachedLease, session: string | undefined,
  generation: number, createdStore?: BrowserCreatedStore) {
  const { database, access, filename } = createBrowserStore({ account, target, version, multiTab, lease });
  const binding = { targetId: target, actorId: actorOf(account) };
  let opened: OpenScope | undefined;
  let recovery: PreparedNotesRecovery | undefined;
  let notes: NotesClient | undefined;
  let stopStatus: (() => void) | undefined;
  let stopAccess: (() => void) | undefined;
  let stopRecovery: (() => void) | undefined;
  let stopSharedAccess = () => {};
  const openingFence = () => {
    if (!ownsOpening(generation)) { throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.scope-closed" } }); }
    if (access.access.current().kind !== "allowed") { throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.access-expired" } }); }
  };
  const authority = createNotesAuthorityRecovery(globalThis.location.origin, binding, () => {
    const owned = opened;
    if (owned !== undefined) {
      const captured = owned.credentialGeneration;
      return { session: owned.session, assertCurrent: () => { assertRecoveryCurrent(owned, captured); },
        onAccessDenied: () => { revokeScope(owned, captured); } };
    }
    return { session, assertCurrent: openingFence, onAccessDenied() {
      if (!ownsOpening(generation)) { return; }
      invalidateLease(account, target);
      access.revoke();
      error = "browser.access-denied";
      notify();
    } };
  });
  try {
    await database.init();
    if (!ownsOpening(generation)) { throw new Error("Opening scope was closed"); }
    recovery = await prepareBrowserRecovery({ database, binding, access, authority, openingFence, createdStore });
    assertPreparedScope(generation, access);
    notes = createBrowserFeatureClient(database, access.access, { version, recovery, multiTab, filename });
    const noteId = localStorage.getItem(noteKey(account));
    rememberOpeningLease(account, lease);
    stopStatus = database.registerListener({ statusChanged: notify });
    stopAccess = access.access.subscribe(notify);
    const owned: OpenScope = { account, database, notes, access, recovery, stopStatus,
      stopAccess: () => { stopAccess?.(); stopSharedAccess(); }, stopRecovery: () => { stopRecovery?.(); }, session,
      noteId: noteId !== null && uuid.test(noteId) ? noteId : null,
      credentialGeneration: 0, closing: false, closePromise: undefined, remainingCleanup: undefined,
      uploading: undefined, disconnecting: undefined, resuming: false };
    opened = owned;
    scope = owned;
    error = null;
    stopSharedAccess = observeSharedLease(owned);
    if (recovery !== undefined) { stopRecovery = recovery.subscribe(() => { recoveryChanged(owned); }); }
    notify();
  } catch (failure) {
    const reportFailure = opening && openingGeneration === generation;
    if (scope?.database !== database) {
      scope = failedOpeningScope(database, access, notes, recovery, [stopStatus, stopAccess, stopRecovery, stopSharedAccess]);
    }
    // The same close owner retains every failed disposer and the native handle.
    // A new opening must not replace this sealed scope while cleanup is owed.
    try { await close(); }
    catch (cleanupFailure) {
      throw new AggregateError([failure, cleanupFailure], "Reference opening and cleanup failed", { cause: cleanupFailure });
    }
    if (reportFailure) { return fail(failure instanceof BrowserFailure ? failure.code : "browser.storage-unavailable"); }
    throw failure;
  }
}

async function open(account: BrowserAccount, session: string, createdStore?: BrowserCreatedStore) {
  const generation = beginOpening();
  try {
    if (createdStore !== undefined && (!syncReferenceRetentionEnabled || generation !== 1)) {
      throw new Error("Creation provenance is only accepted by the first recovery Host opening");
    }
    const snapshot = multiTab ? leaseSnapshot(account) : null;
    const result = await fetchCredentials(account, session, target);
    if (!ownsOpening(generation)) { throw new Error("Opening scope was closed"); }
    if (multiTab) {
      assertLeaseNotInvalidated(account, snapshot);
      rememberLease(account, result.lease);
    }
    await openScope(account, result.lease, session, generation, createdStore);
  } catch (failure) {
    reportOpeningFailure(account, generation, failure);
    throw failure;
  } finally { opening = false; }
}

async function openCached(account: BrowserAccount) {
  const generation = beginOpening();
  try {
    await openScope(account, cachedLease(account, target), undefined, generation);
  } catch (failure) {
    reportOpeningFailure(account, generation, failure);
    throw failure;
  } finally { opening = false; }
}

function ownsCredentials(owned: OpenScope, generation: number) {
  return scope === owned && !owned.closing && owned.credentialGeneration === generation;
}

function sealRevokedScope(owned: OpenScope) {
  owned.credentialGeneration++;
  error = "browser.access-denied";
  owned.session = undefined;
  owned.access.revoke();
  notify();
  // Called from the native uploader, so do not wait for its own shutdown here.
  void requestBrowserDisconnect(owned).catch(() => {
    if (scope === owned && !owned.closing) { error = "browser.storage-unavailable"; notify(); }
  });
}

function revokeScope(owned: OpenScope, generation: number) {
  if (!ownsCredentials(owned, generation)) { return; }
  try { invalidateLease(owned.account, target); }
  finally { sealRevokedScope(owned); }
}

function assertLeaseNotInvalidated(account: BrowserAccount, snapshot: string | null) {
  if (multiTab && leaseSnapshot(account) !== snapshot && !sharedLeaseAllowed(account, target)) {
    throw new BrowserFailure("browser.access-denied");
  }
}

async function authenticate(owned: OpenScope, session: string, generation: number) {
  if (!ownsCredentials(owned, generation)) { throw new Error("Credential scope is no longer current"); }
  const snapshot = multiTab ? leaseSnapshot(owned.account) : null;
  let result: Awaited<ReturnType<typeof fetchCredentials>>;
  try {
    result = await fetchCredentials(owned.account, session, target);
    assertLeaseNotInvalidated(owned.account, snapshot);
  }
  catch (failure) {
    if (ownsCredentials(owned, generation) && failure instanceof BrowserFailure) {
      error = failure.code;
      if (failure.code === "browser.access-denied") { revokeScope(owned, generation); }
      notify();
    }
    throw failure;
  }
  if (!ownsCredentials(owned, generation)) { throw new Error("Credential scope changed during refresh"); }
  rememberLease(owned.account, result.lease);
  owned.access.refresh(result.lease.expiresAt);
  error = null;
  notify();
  return result.credentials;
}

async function refreshCredentials(session: string) {
  const owned = current();
  const generation = ++owned.credentialGeneration;
  await pauseBrowserUploads(owned);
  await authenticate(owned, session, generation);
  if (!ownsCredentials(owned, generation)) { throw new Error("Scope closed during credential refresh"); }
  owned.session = session;
  notify();
}

async function closeScope(owned: OpenScope | FailedOpeningScope) {
  const failures: unknown[] = [];
  const cleanup = "notes" in owned ? owned.remainingCleanup ??= new Set([
    () => owned.notes.close(),
    // SharedWorker owns the stream; close only this tab's provider. Explicit
    // Disconnect/refresh/revocation still pause the shared scope.
    async () => {
      if (!multiTab) { await pauseBrowserUploads(owned); }
      else if (owned.uploading !== undefined) { await Promise.allSettled([owned.uploading]); }
    },
    owned.stopStatus,
    owned.stopAccess,
    owned.stopRecovery,
    () => owned.recovery?.close(),
    () => { owned.access.close(); },
  ]) : owned.remainingCleanup;
  // Try every owned cleanup step; an explicit retry must not call a successful
  // disposer again. A failed native close never releases this scope's ownership.
  for (const dispose of cleanup) {
    try { await Promise.resolve().then(dispose); cleanup.delete(dispose); }
    catch (failure) { failures.push(failure); }
  }
  // A failed owned disposer can still owe durable recovery metadata. Keep its
  // borrowed database and this sealed scope until an explicit retry succeeds.
  if (failures.length > 0) { throw new AggregateError(failures, "Reference scope cleanup failed"); }
  try {
    await owned.database.close({ disconnect: !multiTab });
    if (scope === owned) { scope = undefined; }
  } catch (failure) { failures.push(failure); }
  if (failures.length > 0) { throw new AggregateError(failures, "Reference scope cleanup failed"); }
}

function close(): Promise<void> {
  openingGeneration++;
  const owned = scope;
  if (owned === undefined) { return Promise.resolve(); }
  if (owned.closePromise !== undefined) { return owned.closePromise; }
  owned.closing = true;
  if ("credentialGeneration" in owned) { owned.credentialGeneration++; }
  if (error === "browser.close-failed") { error = null; }
  // Notes close seals and fences feature writes even when cleanup reports an
  // error. Remote queue drain is never a prerequisite for releasing this Host.
  owned.closePromise = closeScope(owned).catch((failure: unknown) => {
    if (scope === owned || scope === undefined) { error = "browser.close-failed"; }
    throw failure;
  }).finally(() => {
    owned.closePromise = undefined;
    notify();
  });
  notify();
  return owned.closePromise;
}

function scopeConnector(owned: OpenScope, generation: number, selection?: NoteRecoverySelection): PowerSyncBackendConnector {
  const assertCurrent = () => { assertRecoveryCurrent(owned, generation); };
  const session = () => {
    assertCurrent();
    return owned.session;
  };
  const requireSession = () => {
    const value = session();
    if (value === undefined) { throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.credentials-unavailable" } }); }
    return value;
  };
  const denied = () => { revokeScope(owned, generation); };
  const upstream = owned.recovery === undefined
    ? connector(globalThis.location.origin, requireSession(), denied)
    : connector(globalThis.location.origin, session, denied, {
      prepared: owned.recovery, assertCurrent, ...(selection === undefined ? {} : { selection }),
    });
  return {
    fetchCredentials() {
      return authenticate(owned, requireSession(), generation);
    },
    uploadData(database) {
      return trackBrowserUpload(owned, async () => {
        assertCurrent();
        if (database !== owned.database) { throw new Error("Upload cannot change its owned database"); }
        await upstream.uploadData(database);
        assertCurrent();
      });
    },
  };
}

async function startConnection(owned: OpenScope): Promise<NoteRecoveryConnect> {
  if (owned.resuming) { return { kind: "refused", reason: { code: "notes.recovery-busy" } }; }
  if (owned.session === undefined) { return { kind: "unavailable", reason: { code: "notes.credentials-unavailable" } }; }
  await refreshCredentials(owned.session);
  const generation = owned.credentialGeneration;
  assertRecoveryCurrent(owned, generation);
  if (owned.recovery !== undefined) {
    const observed = await owned.recovery.refreshAuthority();
    if (observed.kind !== "available") {
      return scope === owned && !owned.closing ? observed : { kind: "unavailable", reason: { code: "notes.scope-closed" } };
    }
    assertRecoveryCurrent(owned, generation);
    const recovery = owned.recovery.current();
    if (recovery.admission.kind === "held") { return { kind: "recovery-only", scope: recovery }; }
  }
  await owned.database.connect(scopeConnector(owned, generation));
  assertRecoveryCurrent(owned, generation);
  notify();
  return { kind: "started" };
}

async function connect(): Promise<NoteRecoveryConnect> {
  const owned = scope;
  if (owned === undefined || owned.closing) { return { kind: "unavailable", reason: { code: "notes.scope-closed" } }; }
  try { return await startConnection(owned); }
  catch (failure) {
    if (failure instanceof NotesRecoveryFailure && (failure.outcome.kind === "unknown" || failure.outcome.kind === "unavailable")) {
      return failure.outcome;
    }
    if (owned.access.access.current().kind !== "allowed") { return { kind: "unavailable", reason: { code: "notes.access-expired" } }; }
    const code = failure instanceof BrowserFailure ? "notes.credentials-unavailable" : "notes.recovery-storage-unavailable";
    return { kind: "unavailable", reason: { code } };
  }
}

const shell = createBrowserShell(notify, (issue) => { error = issue; notify(); });

async function restore() {
  try {
    const account = localStorage.getItem(rememberedAccount);
    if (account === "owner" || account === "other") { await openCached(account); }
  } catch {
    error ??= "browser.cached-scope-unavailable";
    notify();
  }
}

const syncFixture: BrowserFixture = {
  ready: restore(),
  state,
  subscribe(changed) { listeners.add(changed); changed(state()); return () => { listeners.delete(changed); }; },
  open,
  openCached,
  refreshCredentials,
  close,
  connect,
  async disconnect() { await pauseBrowserUploads(current()); notify(); },
  client() { return current().notes; },
  selectNote(noteId) {
    if (noteId !== null && !uuid.test(noteId)) { throw new Error("Invalid note identity"); }
    const owned = current();
    if (noteId === null) { localStorage.removeItem(noteKey(owned.account)); }
    else { localStorage.setItem(noteKey(owned.account), noteId); }
    owned.noteId = noteId;
    notify();
  },
  async resumeOriginalSubmission(selection) {
    const owned = current();
    try {
      return await resumeBrowserSubmission(owned, selection, () => {
        const generation = ++owned.credentialGeneration;
        return { assertCurrent: () => { assertRecoveryCurrent(owned, generation); },
          backend: scopeConnector(owned, generation, selection) };
      });
    } finally { notify(); }
  },
  checkForUpdate: () => shell.checkForUpdate(),
  applyUpdate: () => shell.applyUpdate(close),
  advanceClock(milliseconds) { current().access.advanceClock(milliseconds); notify(); },
  async enqueue(intent) {
    const owned = current();
    if (!multiTab) { await enqueue(owned.database, intent); return; }
    const generation = owned.credentialGeneration;
    await sharedAdmission(target, owned.account, async () => {
      assertRecoveryCurrent(owned, generation);
      await enqueue(owned.database, intent);
    });
  },
  async notes() { return current().database.getAll("SELECT id, title, revision FROM notes"); },
  async receipts() { return current().database.getAll("SELECT id, status FROM receipts"); },
  async pending() { return (await current().database.getNextCrudTransaction()) !== null; },
  async queuedCommand() {
    const transaction = await current().database.getNextCrudTransaction();
    return transaction === null ? null : transaction.crud.map((entry) => ({
      id: entry.id, table: entry.table, op: entry.op, opData: entry.opData,
    }));
  },
  async setStorageReadOnly(enabled) {
    // Fault repair may restore the retained DB's writes after failed cleanup.
    // User-facing APIs still reject this sealed scope; no data is read or changed.
    const owned = !enabled && scope?.closing === true && scope.closePromise === undefined ? scope : current();
    await owned.database.execute(enabled ? "PRAGMA query_only = ON" : "PRAGMA query_only = OFF");
  },
  rejectNextClose() {
    // Exercise PowerSync's real public listener failure, without replacing close.
    const unregister = current().database.registerListener({ closing() {
      unregister();
      throw new Error("One-shot reference closing listener failure");
    } });
  },
  async prepareProjection(rows) {
    const owned = current();
    if (owned.database.currentStatus.connected || await owned.database.getNextCrudTransaction() !== null) {
      throw new Error("Projection setup requires a paused empty native queue");
    }
    for (const row of rows) {
      await owned.database.execute("INSERT OR REPLACE INTO notes (id, title, revision) VALUES (?, ?, ?)", [row.id, row.title, row.revision]);
      const setup = await owned.database.getNextCrudTransaction();
      if (setup === null || setup.crud.some((entry) => entry.table !== "notes")) { throw new Error("Unexpected projection setup transaction"); }
      await setup.complete();
    }
  },
  async damageRecoveryCustody(kind) {
    const owned = current();
    if (owned.recovery === undefined || owned.database.currentStatus.connected ||
        await owned.database.getNextCrudTransaction() !== null) { throw new Error("Custody fault requires an idle recovery fixture"); }
    await owned.database.execute(kind === "missing" ? "DELETE FROM notes_recovery_scope WHERE id = 'scope'"
      : "UPDATE notes_recovery_scope SET target_id = 'wrong-target' WHERE id = 'scope'");
  },
};
if (syncReferenceDiagnosticsEnabled) { Object.assign(globalThis, { syncFixture }); }
mountBrowserUi(syncFixture, document);
