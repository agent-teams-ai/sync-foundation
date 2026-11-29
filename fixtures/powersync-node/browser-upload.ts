import type { CommonPowerSyncDatabase, PowerSyncBackendConnector } from "@powersync/common";
import type { NotesClient } from "./notes-client.contracts.ts";
import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";
import type { PreparedNotesRecovery } from "./notes-recovery.composition-contracts.ts";
import type { NoteRecoveryResume, NoteRecoverySelection } from "./notes-recovery.contracts.ts";

/** Mutable fields belong to the existing Host scope, never another upload owner. */
export interface BrowserUploadScope {
  readonly database: CommonPowerSyncDatabase;
  readonly notes: NotesClient;
  readonly recovery: PreparedNotesRecovery | undefined;
  uploading: Promise<void> | undefined;
  disconnecting: Promise<void> | undefined;
  resuming: boolean;
}

export function trackBrowserUpload(owned: BrowserUploadScope, perform: () => Promise<void>): Promise<void> {
  if (owned.uploading !== undefined) {
    return Promise.reject(new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.recovery-busy" } }));
  }
  const pending: Promise<void> = Promise.resolve().then(perform).finally(() => {
    if (owned.uploading === pending) { owned.uploading = undefined; }
  });
  owned.uploading = pending;
  return pending;
}

/** A callback inside upload requests shutdown without waiting for itself. */
export function requestBrowserDisconnect(owned: BrowserUploadScope): Promise<void> {
  if (owned.disconnecting !== undefined) { return owned.disconnecting; }
  const pending: Promise<void> = owned.database.disconnect().finally(() => {
    if (owned.disconnecting === pending) { owned.disconnecting = undefined; }
  });
  owned.disconnecting = pending;
  return pending;
}

/** Pause the native producer and await any already owned pass, without draining. */
export async function pauseBrowserUploads(owned: BrowserUploadScope) {
  const failures: unknown[] = [];
  try { await requestBrowserDisconnect(owned); } catch (failure) { failures.push(failure); }
  const uploading = owned.uploading;
  if (uploading !== undefined) { await Promise.allSettled([uploading]); }
  if (failures.length > 0) { throw new AggregateError(failures, "Native disconnect did not finish"); }
}

function unavailable(): NoteRecoveryResume {
  return { kind: "unavailable", reason: { code: "notes.recovery-storage-unavailable" } };
}

async function assertSelectedHead(owned: BrowserUploadScope, selection: NoteRecoverySelection, assertCurrent: () => void) {
  const selected = await owned.notes.read(selection.noteId);
  assertCurrent();
  if (selected.kind !== "available" || selected.value.submission?.requestId !== selection.requestId) {
    throw new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.recovery-selection-changed" } });
  }
  const head = await owned.database.getNextCrudTransaction();
  assertCurrent();
  if (head?.crud.length !== 1 || head.crud[0]?.id !== selection.requestId) {
    throw new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.recovery-not-head" } });
  }
}

/** One explicit pass through the same connector used by native background upload. */
export async function resumeBrowserSubmission(
  owned: BrowserUploadScope,
  selection: NoteRecoverySelection,
  capture: () => { readonly assertCurrent: () => void; readonly backend: PowerSyncBackendConnector },
): Promise<NoteRecoveryResume> {
  if (owned.recovery === undefined) { return { kind: "unavailable", reason: { code: "notes.recovery-contract-unavailable" } }; }
  if (owned.resuming) { return { kind: "refused", reason: { code: "notes.recovery-busy" } }; }
  owned.resuming = true;
  try {
    const pass = capture();
    await pauseBrowserUploads(owned);
    pass.assertCurrent();
    await assertSelectedHead(owned, selection, pass.assertCurrent);
    await pass.backend.uploadData(owned.database);
    pass.assertCurrent();
    const value = await owned.notes.read(selection.noteId);
    pass.assertCurrent();
    if (value.kind !== "available") { return unavailable(); }
    if (value.value.submission?.requestId !== selection.requestId) {
      return { kind: "refused", reason: { code: "notes.recovery-selection-changed" } };
    }
    const outcome = value.value.commandRecovery?.outcome;
    return outcome?.kind === "settled" ? { kind: "completed", receipt: outcome.receipt } : unavailable();
  } catch (failure) {
    return failure instanceof NotesRecoveryFailure ? failure.outcome : unavailable();
  } finally { owned.resuming = false; }
}
