import type { CommonPowerSyncDatabase } from "@powersync/common";
import type { NoteRead, NoteReason, NotesAccess, NotesClient } from "./notes-client.contracts.ts";
import type { NotesRecoveryScope } from "./notes-recovery.contracts.ts";
import { fenceNoteRecovery } from "./notes-client.recovery.ts";
import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";

export interface NoteSubscription {
  readonly close: () => Promise<void>;
}

interface ObservationScope {
  readonly read: NotesClient["read"];
  readonly guard: () => NoteReason | null;
  readonly isClosed: () => boolean;
  readonly remove: (subscription: NoteSubscription) => void;
  readonly recovery?: NotesRecoveryScope;
}

function currentNote(value: NoteRead, scope: ObservationScope): NoteRead {
  const denied = scope.guard();
  if (denied !== null) { return { kind: "unavailable", reason: denied }; }
  if (value.kind === "unavailable") { return value; }
  try { return fenceNoteRecovery(value, scope.recovery?.current()); }
  catch (error) {
    return { kind: "unavailable", reason: scope.guard() ?? (error instanceof NotesRecoveryFailure
      ? error.outcome.reason : { code: "notes.storage-unavailable" }) };
  }
}

/** All batched native writes matter, including upload completion without a connection. */
export function observeNote(
  database: CommonPowerSyncDatabase, access: NotesAccess,
  request: { readonly noteId: string; readonly changed: (value: NoteRead) => void },
  scope: ObservationScope,
): NoteSubscription {
  let stopped = false;
  let stopping: Promise<void> | null = null;
  let serial = 0;
  const visible = () => !stopped && !scope.isClosed();
  const publish = async () => {
    const ownSerial = ++serial;
    const value = await scope.read(request.noteId);
    if (visible() && serial === ownSerial) {
      request.changed(currentNote(value, scope));
    }
  };
  const unwatchAccess = access.subscribe(() => { void publish(); });
  const unwatchRecovery = scope.recovery?.subscribe(() => { void publish(); });
  // CommonPowerSyncDatabase.database and DBAdapterListener.tablesUpdated are
  // public APIs. Observe native batches without depending on private table
  // names. A receipt notification alone can precede transaction.complete().
  const unwatchDatabase = database.database.registerListener({ tablesUpdated: () => { void publish(); } });
  void publish();
  const subscription: NoteSubscription = {
    close() {
      if (stopping !== null) { return stopping; }
      stopped = true;
      const failures: unknown[] = [];
      try { unwatchAccess(); } catch (error) { failures.push(error); }
      try { unwatchRecovery?.(); } catch (error) { failures.push(error); }
      try { unwatchDatabase(); } catch (error) { failures.push(error); }
      scope.remove(subscription);
      stopping = failures.length === 0 ? Promise.resolve()
        : Promise.reject(new AggregateError(failures, "Notes observation cleanup failed"));
      return stopping;
    },
  };
  return subscription;
}
