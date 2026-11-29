import type { CommonPowerSyncDatabase } from "@powersync/common";
import { maximumTitleLength } from "./notes.ts";
import { admitNoteDraft } from "./notes-client.admission.ts";
import { inspectNoteQueue, isNoteId, isRevision, maximumNoteDrafts, readDraft, readProjection, readSubmission } from "./notes-client.storage.ts";
import type { DraftAdmission, DraftSave, NoteAction, NoteRead, NoteReason, NotesAccess, NotesClient } from "./notes-client.contracts.ts";

/** The Host has already initialized and owns this fixed-scope database. */
export function createNotesClient(
  database: CommonPowerSyncDatabase,
  access: NotesAccess,
  options: { readonly version: 1 | 2 } = { version: 2 },
): NotesClient {
  const version = options.version;
  let closed = false;
  const writes = new Set<Promise<unknown>>();
  const subscriptions = new Set<{ readonly close: () => Promise<void> }>();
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
    async read(inputId): Promise<NoteRead> {
      const denied = guard();
      if (denied !== null) { return { kind: "unavailable", reason: denied }; }
      if (!isNoteId(inputId)) { return { kind: "unavailable", reason: { code: "notes.invalid-input" } }; }
      const noteId = inputId.toLowerCase();
      try {
        const value = await database.readTransaction(async (tx) => ({
          projection: await readProjection(tx, noteId),
          draft: await readDraft(tx, noteId, version),
          submission: await readSubmission(tx, noteId),
        }));
        const queue = await inspectNoteQueue(database, noteId);
        const afterRead = guard();
        if (afterRead !== null) { return { kind: "unavailable", reason: afterRead }; }
        const supported = value.draft === null || value.draft.format <= version;
        const reason: NoteReason | null = !supported ? { code: "notes.unsupported-version" }
          : queue.reason ?? (queue.pending || value.submission?.state === "pending-or-unknown"
            ? { code: "notes.pending-command" } : null);
        const actions: NoteAction[] = ["read"];
        if (value.draft !== null) { actions.push("export"); }
        if (supported && (value.draft !== null || value.projection !== null)) { actions.push("edit"); }
        if (value.draft !== null && supported && reason === null) {
          if (value.submission?.state === "conflict") {
            if (value.projection !== null) { actions.push("review-conflict"); }
          } else { actions.push("submit"); }
        }
        return { kind: "available", value: {
          noteId,
          projection: value.projection,
          draft: value.draft === null ? null : {
            title: value.draft.title, revision: value.draft.revision,
            baseRevision: value.draft.baseRevision, annotation: value.draft.annotation,
          },
          submission: value.submission === null ? null : {
            requestId: value.submission.requestId, draftRevision: value.submission.draftRevision,
            title: value.submission.title, expectedRevision: value.submission.expectedRevision,
            state: value.submission.state,
            observation: value.submission.state === "committed" && value.submission.acceptedRevision !== null &&
              value.projection !== null && value.projection.revision >= value.submission.acceptedRevision
              ? "observed" : "not-observed",
          },
          reason, actions,
        } };
      } catch {
        const latest = guard();
        return { kind: "unavailable", reason: latest ?? { code: "notes.storage-unavailable" } };
      }
    },
    watch(noteId, changed) {
      if (closed || !isNoteId(noteId)) {
        changed({ kind: "unavailable", reason: guard() ?? { code: "notes.invalid-input" } });
        return { close: async () => {} };
      }
      const controller = new AbortController();
      let stopped = false;
      let serial = 0;
      const publish = async () => {
        const ownSerial = ++serial;
        const value = await client.read(noteId);
        if (!stopped && !closed && serial === ownSerial) { changed(value); }
      };
      const unwatchAccess = access.subscribe(() => { void publish(); });
      const unwatchStatus = database.registerListener({ statusChanged: () => { void publish(); } });
      const observing = (async () => {
        try {
          // Native table observation includes in-place text/status changes;
          // watching only row IDs would suppress those changes as equal results.
          for await (const _change of database.onChange({
            tables: ["notes", "note_drafts", "receipts"], triggerImmediate: true, signal: controller.signal,
          })) { await publish(); }
        } catch {
          if (!stopped && !closed) { changed({ kind: "unavailable", reason: guard() ?? { code: "notes.storage-unavailable" } }); }
        }
      })();
      const subscription = {
        async close() {
          if (!stopped) {
            stopped = true;
            unwatchAccess();
            unwatchStatus();
            controller.abort();
            subscriptions.delete(subscription);
          }
          await observing;
        },
      };
      subscriptions.add(subscription);
      return subscription;
    },
    async saveDraft(input): Promise<DraftSave> {
      if (!isNoteId(input.noteId) || typeof input.title !== "string" || input.title.length > maximumTitleLength ||
          !Number.isSafeInteger(input.expectedDraftRevision) || input.expectedDraftRevision < 0) {
        return { kind: "refused", reason: { code: "notes.invalid-input" } };
      }
      const noteId = input.noteId.toLowerCase();
      return write(() => database.writeTransaction(async (tx): Promise<DraftSave> => {
        const denied = guard();
        if (denied !== null) { return { kind: "refused", reason: denied }; }
        const draft = await readDraft(tx, noteId, version);
        const afterRead = guard();
        if (afterRead !== null) { return { kind: "refused", reason: afterRead }; }
        if (draft !== null && draft.format > version) { return { kind: "refused", reason: { code: "notes.unsupported-version" } }; }
        if ((draft?.revision ?? 0) !== input.expectedDraftRevision) {
          return { kind: "refused", reason: { code: "notes.stale-draft", currentRevision: draft?.revision ?? 0 } };
        }
        const revision = input.expectedDraftRevision + 1;
        if (!isRevision(revision)) { return { kind: "refused", reason: { code: "notes.invalid-input" } }; }
        if (draft === null) {
          const count = await tx.getOptional<{ value: number }>("SELECT COUNT(*) AS value FROM note_drafts");
          if (count === null || count.value >= maximumNoteDrafts) {
            return { kind: "refused", reason: { code: "notes.draft-capacity" } };
          }
          const projection = await readProjection(tx, noteId);
          if (projection === null) { return { kind: "refused", reason: { code: "notes.projection-unavailable" } }; }
          const beforeWrite = guard();
          if (beforeWrite !== null) { return { kind: "refused", reason: beforeWrite }; }
          await tx.execute("INSERT INTO note_drafts (id, format_version, title, revision, base_revision) VALUES (?, ?, ?, ?, ?)",
            [noteId, version, input.title, revision, projection.revision]);
        } else {
          let baseRevision = draft.baseRevision;
          const previous = await readSubmission(tx, noteId);
          if (previous?.state === "committed" && previous.draftRevision === draft.revision) {
            const projection = await readProjection(tx, noteId);
            // Only a new edit of this already observed own submission starts
            // from its accepted base. Earlier unsent work and foreign updates
            // never acquire a different base implicitly.
            if (projection !== null && projection.revision === previous.acceptedRevision && projection.title === previous.title) {
              baseRevision = projection.revision;
            }
          }
          const beforeWrite = guard();
          if (beforeWrite !== null) { return { kind: "refused", reason: beforeWrite }; }
          await tx.execute("UPDATE note_drafts SET format_version = ?, title = ?, revision = ?, base_revision = ? WHERE id = ?",
            [version, input.title, revision, baseRevision, noteId]);
        }
        return { kind: "saved", revision };
      }), (reason): DraftSave => ({ kind: "refused", reason }));
    },
    async submitDraft(input): Promise<DraftAdmission> {
      if (!isNoteId(input.noteId) || !isRevision(input.draftRevision)) {
        return { kind: "refused", reason: { code: "notes.invalid-input" } };
      }
      return write(() => admitNoteDraft(database, version, input.noteId.toLowerCase(), input.draftRevision, guard),
        (reason): DraftAdmission => ({ kind: "refused", reason }));
    },
    async resolveConflict(input): Promise<DraftAdmission> {
      if (!isNoteId(input.noteId) || !isNoteId(input.requestId) ||
          !isRevision(input.draftRevision) || !isRevision(input.observedRevision)) {
        return { kind: "refused", reason: { code: "notes.invalid-input" } };
      }
      return write(() => admitNoteDraft(database, version, input.noteId.toLowerCase(), input.draftRevision, guard,
        { requestId: input.requestId.toLowerCase(), observedRevision: input.observedRevision }),
      (reason): DraftAdmission => ({ kind: "refused", reason }));
    },
    async exportDraft(inputId) {
      const denied = guard();
      if (denied !== null) { return { kind: "refused", reason: denied }; }
      if (!isNoteId(inputId)) { return { kind: "refused", reason: { code: "notes.invalid-input" } }; }
      try {
        const draft = await readDraft(database, inputId.toLowerCase(), version);
        const afterRead = guard();
        if (afterRead !== null) { return { kind: "refused", reason: afterRead }; }
        if (draft === null) { return { kind: "refused", reason: { code: "notes.draft-missing" } }; }
        return { kind: "exported", format: "notes-draft-v1", text: JSON.stringify({
          format: "notes-draft-v1", sourceFormatVersion: draft.format,
          complete: draft.format <= version, noteId: inputId.toLowerCase(),
          title: draft.title, draftRevision: draft.revision,
          baseRevision: draft.baseRevision, annotation: draft.annotation,
        }, null, 2) };
      } catch { return { kind: "refused", reason: guard() ?? { code: "notes.storage-unavailable" } }; }
    },
    async close() {
      closed = true;
      const cleanup = await Promise.allSettled([...subscriptions].map((subscription) => subscription.close()));
      await Promise.allSettled([...writes]);
      const failures: unknown[] = [];
      for (const result of cleanup) { if (result.status === "rejected") { failures.push(result.reason); } }
      if (failures.length !== 0) { throw new AggregateError(failures, "Notes observation cleanup failed after local writes settled"); }
    },
  };
  return client;
}
