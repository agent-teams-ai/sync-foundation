import type { CommonPowerSyncDatabase } from "@powersync/common";
import { admitNoteDraft } from "./notes-client.admission.ts";
import { saveNoteDraft } from "./notes-client.drafts.ts";
import { observeNote } from "./notes-client.observation.ts";
import type { NoteSubscription } from "./notes-client.observation.ts";
import { exportNoteDraft, readNote } from "./notes-client.read.ts";
import { isNoteId, isRevision } from "./notes-client.storage.ts";
import type { DraftAdmission, DraftSave, NoteReason, NotesAccess, NotesClient } from "./notes-client.contracts.ts";

/** The Host has already initialized and owns this fixed-scope database. */
export function createNotesClient(
  database: CommonPowerSyncDatabase,
  access: NotesAccess,
  options: { readonly version: 1 | 2 } = { version: 2 },
): NotesClient {
  const version = options.version;
  let closed = false;
  let closing: Promise<void> | null = null;
  const writes = new Set<Promise<unknown>>();
  const subscriptions = new Set<NoteSubscription>();
  function guard(): NoteReason | null {
    if (closed) { return { code: "notes.scope-closed" }; }
    return access.current().kind === "allowed" ? null : { code: "notes.access-expired" };
  }
  async function write<Result>(action: () => Promise<Result>, failed: (reason: NoteReason) => Result): Promise<Result> {
    const denial = guard();
    if (denial !== null) { return failed(denial); }
    const pending = Promise.resolve().then(action).catch(() => failed({ code: "notes.storage-unavailable" }));
    writes.add(pending);
    try { return await pending; } finally { writes.delete(pending); }
  }
  const client: NotesClient = {
    read: (inputId) => readNote(database, version, inputId, guard),
    watch(noteId, changed) {
      if (closed || !isNoteId(noteId)) {
        changed({ kind: "unavailable", reason: guard() ?? { code: "notes.invalid-input" } });
        return { close: async () => {} };
      }
      const subscription = observeNote(database, access, { noteId, changed }, {
        read: client.read, guard, isClosed: () => closed,
        remove: (value) => { subscriptions.delete(value); },
      });
      subscriptions.add(subscription);
      return subscription;
    },
    saveDraft: (input) => write(() => saveNoteDraft(database, version, input, guard),
      (reason): DraftSave => ({ kind: "refused", reason })),
    async submitDraft(input): Promise<DraftAdmission> {
      if (!isNoteId(input.noteId) || !isRevision(input.draftRevision)) {
        return { kind: "refused", reason: { code: "notes.invalid-input" } };
      }
      return write(() => admitNoteDraft(database, {
        version, noteId: input.noteId.toLowerCase(), draftRevision: input.draftRevision,
      }, guard), (reason): DraftAdmission => ({ kind: "refused", reason }));
    },
    async resolveConflict(input): Promise<DraftAdmission> {
      if (!isNoteId(input.noteId) || !isNoteId(input.requestId) ||
          !isRevision(input.draftRevision) || !isRevision(input.observedRevision)) {
        return { kind: "refused", reason: { code: "notes.invalid-input" } };
      }
      return write(() => admitNoteDraft(database, {
        version, noteId: input.noteId.toLowerCase(), draftRevision: input.draftRevision,
        resolution: { requestId: input.requestId.toLowerCase(), observedRevision: input.observedRevision },
      }, guard), (reason): DraftAdmission => ({ kind: "refused", reason }));
    },
    exportDraft: (inputId) => exportNoteDraft(database, version, inputId, guard),
    close() {
      closed = true;
      closing ??= (async () => {
        const cleanup = await Promise.allSettled([...subscriptions].map((subscription) => subscription.close()));
        await Promise.allSettled(writes);
        const failures: unknown[] = [];
        for (const result of cleanup) { if (result.status === "rejected") { failures.push(result.reason); } }
        if (failures.length !== 0) { throw new AggregateError(failures, "Notes observation cleanup failed after local writes settled"); }
      })();
      return closing;
    },
  };
  return client;
}
