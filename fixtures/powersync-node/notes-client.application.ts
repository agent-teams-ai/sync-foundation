import type { NotesReader } from "./notes-client.storage.ts";
import type { CommonPowerSyncDatabase } from "@powersync/common";
import { admitNoteDraft } from "./notes-client.admission.ts";
import { saveNoteDraft } from "./notes-client.drafts.ts";
import { observeNote } from "./notes-client.observation.ts";
import type { NoteSubscription } from "./notes-client.observation.ts";
import { exportNoteDraft, readNote } from "./notes-client.read.ts";
import { isNoteId, isRevision } from "./notes-client.storage.ts";
import type {
  DraftAdmission,
  DraftSave,
  NoteReason,
  NotesAccess,
  NotesClient,
} from "./notes-client.contracts.ts";
import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";
import type { NoteOutcomeLookup, NotesRecoveryFeature } from "./notes-recovery.contracts.ts";

/** The platform supplies a real ID source within the current native transaction. */
export type NotesRequestId = (reader: NotesReader) => Promise<string>;
export interface NotesClientOptions {
  readonly version?: 1 | 2;
  readonly recovery?: NotesRecoveryFeature;
  /** Host may serialize admission across native handles to the same FIFO. */
  readonly serializeAdmission?: (work: () => Promise<DraftAdmission>) => Promise<DraftAdmission>;
  /** Other feature-owned routes admitted by this same fixed Host. */
  readonly otherCommandTables?: readonly string[];
}

function unavailableLookup(
  reason: NoteReason,
): Extract<NoteOutcomeLookup, { readonly kind: "unavailable" }> {
  return {
    kind: "unavailable",
    reason:
      reason.code === "notes.access-expired" || reason.code === "notes.scope-closed"
        ? reason
        : { code: "notes.recovery-storage-unavailable" },
  };
}

function notesLifetime(access: NotesAccess) {
  let closed = false;
  let closing: Promise<void> | null = null;
  const writes = new Set<Promise<unknown>>();
  const subscriptions = new Set<NoteSubscription>();
  function guard(): NoteReason | null {
    if (closed) {
      return { code: "notes.scope-closed" };
    }
    return access.current().kind === "allowed" ? null : { code: "notes.access-expired" };
  }
  async function write<Result>(
    action: () => Promise<Result>,
    failed: (reason: NoteReason) => Result,
  ): Promise<Result> {
    const denial = guard();
    if (denial !== null) {
      return failed(denial);
    }
    const pending = Promise.resolve()
      .then(action)
      .catch((error: unknown) =>
        failed(
          error instanceof NotesRecoveryFailure
            ? error.outcome.reason
            : (guard() ?? { code: "notes.storage-unavailable" }),
        ),
      );
    writes.add(pending);
    try {
      return await pending;
    } finally {
      writes.delete(pending);
    }
  }
  return {
    guard,
    write,
    subscriptions,
    isClosed: () => closed,
    close: () => {
      closed = true;
      if (closing !== null) {
        return closing;
      }
      const attempt: Promise<void> = Promise.resolve()
        .then(async () => {
          const cleanup = await Promise.allSettled(
            [...subscriptions].map((subscription) => subscription.close()),
          );
          await Promise.allSettled(writes);
          const failures: unknown[] = [];
          for (const result of cleanup) {
            if (result.status === "rejected") {
              failures.push(result.reason);
            }
          }
          if (failures.length !== 0) {
            throw new AggregateError(
              failures,
              "Notes observation cleanup failed after tracked work settled",
            );
          }
          return;
        })
        .catch((error: unknown) => {
          if (closing === attempt) {
            closing = null;
          }
          throw error;
        });
      closing = attempt;
      return attempt;
    },
  };
}

/** The Host has already initialized and owns this fixed-scope database. */
export function createNotesClient(
  database: CommonPowerSyncDatabase,
  access: NotesAccess,
  options: NotesClientOptions & { readonly createRequestId: NotesRequestId },
): NotesClient {
  const version = options.version ?? 2;
  const otherCommandTables = Object.freeze([...(options.otherCommandTables ?? [])]);
  const serializeAdmission =
    options.serializeAdmission ?? ((work: () => Promise<DraftAdmission>) => work());
  const lifetime = notesLifetime(access);
  const { guard, write, subscriptions } = lifetime;
  const client: NotesClient = {
    resolveCommandOutcome: (selection) =>
      write(async (): Promise<NoteOutcomeLookup> => {
        const before = guard();
        if (before !== null) {
          return unavailableLookup(before);
        }
        const outcome: NoteOutcomeLookup =
          options.recovery === undefined
            ? { kind: "unavailable", reason: { code: "notes.recovery-contract-unavailable" } }
            : await options.recovery.resolveCommandOutcome({
                noteId: selection.noteId.toLowerCase(),
                requestId: selection.requestId.toLowerCase(),
              });
        const after = guard();
        return after === null ? outcome : unavailableLookup(after);
      }, unavailableLookup),
    read: (inputId) =>
      readNote(database, version, inputId, guard, { ...options, otherCommandTables }),
    watch(noteId, changed) {
      if (lifetime.isClosed() || !isNoteId(noteId)) {
        changed({ kind: "unavailable", reason: guard() ?? { code: "notes.invalid-input" } });
        return { close: async () => {} };
      }
      const subscription = observeNote(
        database,
        access,
        { noteId, changed },
        {
          read: client.read,
          guard,
          isClosed: lifetime.isClosed,
          remove: (value) => {
            subscriptions.delete(value);
          },
          ...(options.recovery === undefined ? {} : { recovery: options.recovery }),
        },
      );
      subscriptions.add(subscription);
      return subscription;
    },
    saveDraft: (input) =>
      write(
        () => saveNoteDraft(database, version, input, guard, options.recovery),
        (reason): DraftSave => ({ kind: "refused", reason }),
      ),
    async submitDraft(input): Promise<DraftAdmission> {
      if (!isNoteId(input.noteId) || !isRevision(input.draftRevision)) {
        return { kind: "refused", reason: { code: "notes.invalid-input" } };
      }
      return write(
        () =>
          serializeAdmission(() =>
            admitNoteDraft(
              database,
              {
                version,
                noteId: input.noteId.toLowerCase(),
                draftRevision: input.draftRevision,
                otherCommandTables,
                createRequestId: options.createRequestId,
                ...(options.recovery === undefined ? {} : { recovery: options.recovery }),
              },
              guard,
            ),
          ),
        (reason): DraftAdmission => ({ kind: "refused", reason }),
      );
    },
    async resolveConflict(input): Promise<DraftAdmission> {
      if (
        !isNoteId(input.noteId) ||
        !isNoteId(input.requestId) ||
        !isRevision(input.draftRevision) ||
        !isRevision(input.observedRevision)
      ) {
        return { kind: "refused", reason: { code: "notes.invalid-input" } };
      }
      return write(
        () =>
          serializeAdmission(() =>
            admitNoteDraft(
              database,
              {
                version,
                noteId: input.noteId.toLowerCase(),
                draftRevision: input.draftRevision,
                otherCommandTables,
                createRequestId: options.createRequestId,
                resolution: {
                  requestId: input.requestId.toLowerCase(),
                  observedRevision: input.observedRevision,
                },
                ...(options.recovery === undefined ? {} : { recovery: options.recovery }),
              },
              guard,
            ),
          ),
        (reason): DraftAdmission => ({ kind: "refused", reason }),
      );
    },
    exportDraft: (inputId) => exportNoteDraft(database, version, inputId, guard),
    close: lifetime.close,
  };
  return client;
}
