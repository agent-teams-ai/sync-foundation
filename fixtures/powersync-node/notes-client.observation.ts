import type { CommonPowerSyncDatabase } from "@powersync/common";
import type { NoteRead, NoteReason, NotesAccess, NotesClient } from "./notes-client.contracts.ts";

export interface NoteSubscription {
  readonly close: () => Promise<void>;
}

interface ObservationScope {
  readonly read: NotesClient["read"];
  readonly guard: () => NoteReason | null;
  readonly isClosed: () => boolean;
  readonly remove: (subscription: NoteSubscription) => void;
}

/** Table notifications and connection status come from the native engine. */
export function observeNote(
  database: CommonPowerSyncDatabase, access: NotesAccess,
  request: { readonly noteId: string; readonly changed: (value: NoteRead) => void },
  scope: ObservationScope,
): NoteSubscription {
  const controller = new AbortController();
  let stopped = false;
  let stopping: Promise<void> | null = null;
  let serial = 0;
  const visible = () => !stopped && !scope.isClosed();
  const publish = async () => {
    const ownSerial = ++serial;
    const value = await scope.read(request.noteId);
    if (visible() && serial === ownSerial) {
      const beforePublish = scope.guard();
      request.changed(beforePublish === null ? value : { kind: "unavailable", reason: beforePublish });
    }
  };
  const unwatchAccess = access.subscribe(() => { void publish(); });
  const unwatchStatus = database.registerListener({ statusChanged: () => { void publish(); } });
  const observing = (async () => {
    try {
      // Native table observation includes in-place text/status changes;
      // watching only row IDs suppresses those changes as equal results.
      for await (const change of database.onChange({
        tables: ["notes", "note_drafts", "receipts"], triggerImmediate: true, signal: controller.signal,
      })) { void change; await publish(); }
    } catch {
      if (visible()) {
        request.changed({ kind: "unavailable", reason: scope.guard() ?? { code: "notes.storage-unavailable" } });
      }
    }
  })();
  const subscription: NoteSubscription = {
    close() {
      stopping ??= (async () => {
        stopped = true;
        const failures: unknown[] = [];
        try { unwatchAccess(); } catch (error) { failures.push(error); }
        try { unwatchStatus(); } catch (error) { failures.push(error); }
        controller.abort();
        scope.remove(subscription);
        try { await observing; } catch (error) { failures.push(error); }
        if (failures.length !== 0) { throw new AggregateError(failures, "Notes observation cleanup failed"); }
      })();
      return stopping;
    },
  };
  return subscription;
}
