import { PowerSyncDatabase, WASQLiteVFS } from "@powersync/web";
import { Workbox } from "workbox-window";
import { createBrowserAccess } from "./browser-access.ts";
import { mountBrowserUi } from "./browser-ui.ts";
import { createNotesClient } from "./notes-client.ts";
import { connector, createNotesSchema, enqueue } from "./notes.ts";
import type { PowerSyncBackendConnector } from "@powersync/common";
import type { BrowserAccount, BrowserFixture, BrowserIssue, BrowserState } from "./browser-contracts.ts";
import type { NotesClient } from "./notes-client.contracts.ts";

export type { BrowserFixture } from "./browser-contracts.ts";

declare const syncReferenceBuildVersion: 1 | 2;
const version = syncReferenceBuildVersion;
const target = "sync-reference-target";
const rememberedAccount = "sync-reference-last-account";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

interface CachedLease {
  readonly actor: "fixture-owner" | "fixture-other";
  readonly target: typeof target;
  readonly expiresAt: number;
}

interface OpenScope {
  readonly account: BrowserAccount;
  readonly database: PowerSyncDatabase;
  readonly notes: NotesClient;
  readonly access: ReturnType<typeof createBrowserAccess>;
  readonly stopStatus: () => void;
  readonly stopAccess: () => void;
  session: string | undefined;
  noteId: string | null;
  credentialGeneration: number;
  closing: boolean;
  closePromise: Promise<void> | undefined;
  remainingCleanup: Set<() => Promise<void> | void> | undefined;
}

class BrowserFailure extends Error {
  readonly code: BrowserIssue;
  constructor(code: BrowserIssue) { super(code); this.code = code; }
}

let scope: OpenScope | undefined;
let opening = false;
let openingGeneration = 0;
let assetsReady = false;
let updateAvailable = false;
let registration: ServiceWorkerRegistration | undefined;
let requestedWorker: ServiceWorker | undefined;
let error: BrowserIssue | null = null;
const listeners = new Set<(state: BrowserState) => void>();
const actorOf = (account: BrowserAccount): CachedLease["actor"] => account === "owner" ? "fixture-owner" : "fixture-other";
const leaseKey = (account: BrowserAccount) => "sync-reference-lease-" + account;
const noteKey = (account: BrowserAccount) => "sync-reference-note-" + account;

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
    assetsReady,
    updateAvailable,
    accessAllowed: visible?.access.access.current().kind === "allowed",
    closeState: scope?.closing !== true ? "idle" : scope.closePromise === undefined ? "retryable" : "pending",
    error,
  };
}

function notify() { for (const listener of listeners) { listener(state()); } }

function fail(code: BrowserIssue): never {
  error = code;
  notify();
  throw new BrowserFailure(code);
}

function parseLease(value: unknown, account: BrowserAccount): CachedLease {
  const actor = actorOf(account);
  if (typeof value !== "object" || value === null || !("actor" in value) ||
      !("target" in value) || !("expiresAt" in value) || value.actor !== actor ||
      value.target !== target || typeof value.expiresAt !== "number" ||
      !Number.isSafeInteger(value.expiresAt) || value.expiresAt < 0) {
    throw new BrowserFailure("browser.scope-mismatch");
  }
  return { actor, target, expiresAt: value.expiresAt };
}

async function fetchCredentials(account: BrowserAccount, session: string) {
  let response: Response;
  try {
    response = await fetch("/credentials", { headers: { Authorization: "Bearer " + session }, cache: "no-store" });
  } catch { throw new BrowserFailure("browser.credentials-unavailable"); }
  if (response.status === 401 || response.status === 403) { throw new BrowserFailure("browser.access-denied"); }
  if (!response.ok) { throw new BrowserFailure("browser.credentials-unavailable"); }
  let result: unknown;
  try { result = await response.json(); } catch { throw new BrowserFailure("browser.credentials-unavailable"); }
  const lease = parseLease(result, account);
  if (typeof result !== "object" || result === null || !("endpoint" in result) || !("token" in result) ||
      typeof result.endpoint !== "string" || typeof result.token !== "string" || result.token.length === 0) {
    throw new BrowserFailure("browser.credentials-unavailable");
  }
  return { lease, credentials: { endpoint: result.endpoint, token: result.token } };
}

function rememberLease(account: BrowserAccount, lease: CachedLease) {
  // Only validated, non-secret scope/expiry survives. Bearers stay in memory.
  localStorage.setItem(leaseKey(account), JSON.stringify(lease));
  localStorage.setItem(rememberedAccount, account);
}

function invalidateLease(account: BrowserAccount) {
  // Failed opening must not select another last-opened account.
  localStorage.setItem(leaseKey(account), JSON.stringify({ actor: actorOf(account), target, expiresAt: 0 }));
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
  if (failure.code === "browser.access-denied") { invalidateLease(account); }
  notify();
}

async function openScope(account: BrowserAccount, lease: CachedLease, session: string | undefined, generation: number) {
  const database = new PowerSyncDatabase({
    schema: createNotesSchema(version),
    database: {
      dbFilename: "sync-qualification-" + target + "-" + account + ".sqlite",
      vfs: WASQLiteVFS.SimpleOpfsVFS,
      enableMultiTabs: false,
    },
  });
  const access = createBrowserAccess(lease.expiresAt);
  let notes: NotesClient | undefined;
  try {
    await database.init();
    if (!ownsOpening(generation)) { throw new Error("Opening scope was closed"); }
    notes = createNotesClient(database, access.access, { version });
    const noteId = localStorage.getItem(noteKey(account));
    rememberLease(account, lease);
    const stopStatus = database.registerListener({ statusChanged: notify });
    const stopAccess = access.access.subscribe(notify);
    scope = { account, database, notes, access, stopStatus, stopAccess, session,
      noteId: noteId !== null && uuid.test(noteId) ? noteId : null,
      credentialGeneration: 0, closing: false, closePromise: undefined, remainingCleanup: undefined };
    error = null;
    notify();
  } catch (failure) {
    if (scope?.database === database) {
      scope.closing = true;
      scope.stopStatus();
      scope.stopAccess();
      scope = undefined;
    }
    await notes?.close();
    access.close();
    await database.close();
    if (ownsOpening(generation)) { return fail("browser.storage-unavailable"); }
    throw failure;
  }
}

async function open(account: BrowserAccount, session: string) {
  const generation = beginOpening();
  try {
    const result = await fetchCredentials(account, session);
    if (!ownsOpening(generation)) { throw new Error("Opening scope was closed"); }
    await openScope(account, result.lease, session, generation);
  } catch (failure) {
    reportOpeningFailure(account, generation, failure);
    throw failure;
  } finally { opening = false; }
}

async function openCached(account: BrowserAccount) {
  const generation = beginOpening();
  try {
    const raw = localStorage.getItem(leaseKey(account));
    if (raw === null) { return fail("browser.cached-scope-unavailable"); }
    let value: unknown;
    try { value = JSON.parse(raw); } catch { return fail("browser.cached-scope-unavailable"); }
    await openScope(account, parseLease(value, account), undefined, generation);
  } catch (failure) {
    reportOpeningFailure(account, generation, failure);
    throw failure;
  } finally { opening = false; }
}

function ownsCredentials(owned: OpenScope, generation: number) {
  return scope === owned && !owned.closing && owned.credentialGeneration === generation;
}

function revokeScope(owned: OpenScope, generation: number) {
  if (!ownsCredentials(owned, generation)) { return; }
  owned.credentialGeneration++;
  error = "browser.access-denied";
  try { invalidateLease(owned.account); }
  finally {
    owned.session = undefined;
    owned.access.revoke();
    notify();
    // Called from the native uploader, so do not wait for its own shutdown here.
    void owned.database.disconnect().catch(() => {
      if (scope === owned && !owned.closing) { error = "browser.storage-unavailable"; notify(); }
    });
  }
}

async function authenticate(owned: OpenScope, session: string, generation: number) {
  if (!ownsCredentials(owned, generation)) { throw new Error("Credential scope is no longer current"); }
  let result: Awaited<ReturnType<typeof fetchCredentials>>;
  try { result = await fetchCredentials(owned.account, session); }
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
  await owned.database.disconnect();
  await authenticate(owned, session, generation);
  if (!ownsCredentials(owned, generation)) { throw new Error("Scope closed during credential refresh"); }
  owned.session = session;
  notify();
}

async function closeScope(owned: OpenScope) {
  const failures: unknown[] = [];
  const cleanup = owned.remainingCleanup ??= new Set([
    () => owned.notes.close(),
    () => owned.database.disconnect(),
    owned.stopStatus,
    owned.stopAccess,
    () => { owned.access.close(); },
  ]);
  // Try every owned cleanup step; an explicit retry must not call a successful
  // disposer again. A failed native close never releases this scope's ownership.
  for (const dispose of cleanup) {
    try { await Promise.resolve().then(dispose); cleanup.delete(dispose); }
    catch (failure) { failures.push(failure); }
  }
  try {
    await owned.database.close();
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
  owned.credentialGeneration++;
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

function scopeConnector(owned: OpenScope, session: string): PowerSyncBackendConnector {
  const generation = owned.credentialGeneration;
  const upstream = connector(globalThis.location.origin, session, () => { revokeScope(owned, generation); });
  return {
    fetchCredentials: () => authenticate(owned, session, generation),
    async uploadData(database) {
      if (!ownsCredentials(owned, generation) || owned.access.access.current().kind !== "allowed") {
        throw new Error("The fixed upload scope is unavailable");
      }
      await upstream.uploadData(database);
    },
  };
}

function registerShell(): Workbox | undefined {
  if (!("serviceWorker" in navigator)) {
    error = "browser.assets-unavailable";
    notify();
    return undefined;
  }
  const worker = new Workbox("/sw.js", { scope: "/", type: "classic" });
  const offerUpdate = () => { updateAvailable = true; notify(); };
  worker.addEventListener("installed", (event) => {
    // Match the upstream prompt registration's external-update handling.
    if (event.isUpdate === undefined && event.isExternal === true) { offerUpdate(); }
    else if (event.isUpdate !== true && !updateAvailable) { assetsReady = true; notify(); }
  });
  worker.addEventListener("waiting", offerUpdate);
  worker.addEventListener("controlling", () => {
    // A first install or another tab's activation cannot discard this editor.
    if (navigator.serviceWorker.controller === requestedWorker) { globalThis.location.reload(); }
  });
  void worker.register({ immediate: true }).then((value) => {
    registration = value;
    if (value?.active !== undefined && value.active !== null) { assetsReady = true; notify(); }
    return value;
  }).catch(() => { error = "browser.assets-unavailable"; notify(); });
  return worker;
}

const workbox = registerShell();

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
  async connect() {
    const owned = current();
    if (owned.session === undefined) { return fail("browser.credentials-unavailable"); }
    await refreshCredentials(owned.session);
    const session = current().session;
    if (scope !== owned || owned.closing || session === undefined) { throw new Error("Scope closed before connection"); }
    await owned.database.connect(scopeConnector(owned, session));
    notify();
  },
  async disconnect() { await current().database.disconnect(); notify(); },
  client() { return current().notes; },
  selectNote(noteId) {
    if (!uuid.test(noteId)) { throw new Error("Invalid note identity"); }
    const owned = current();
    localStorage.setItem(noteKey(owned.account), noteId);
    owned.noteId = noteId;
    notify();
  },
  async checkForUpdate() {
    if (registration === undefined || workbox === undefined) { return fail("browser.update-unavailable"); }
    await workbox.update();
  },
  async applyUpdate() {
    const waiting = registration?.waiting;
    if (!updateAvailable || workbox === undefined || waiting === null || waiting === undefined) {
      return fail("browser.update-unavailable");
    }
    await close();
    if (registration?.waiting !== waiting || waiting.state !== "installed") {
      return fail("browser.update-unavailable");
    }
    requestedWorker = waiting;
    workbox.messageSkipWaiting();
  },
  advanceClock(milliseconds) { current().access.advanceClock(milliseconds); notify(); },
  async enqueue(intent) { await enqueue(current().database, intent); },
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
    await current().database.execute(enabled ? "PRAGMA query_only = ON" : "PRAGMA query_only = OFF");
  },
  rejectNextClose() {
    // Exercise PowerSync's real public listener failure, without replacing close.
    const unregister = current().database.registerListener({ closing() {
      unregister();
      throw new Error("One-shot reference closing listener failure");
    } });
  },
};
Object.assign(globalThis, { syncFixture });
mountBrowserUi(syncFixture, document);
