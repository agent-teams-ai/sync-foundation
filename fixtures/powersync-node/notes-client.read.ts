import type { CommonPowerSyncDatabase } from "@powersync/common";
import { inspectNoteQueue, isNoteId, readDraft, readProjection, readSubmission } from "./notes-client.storage.ts";
import type { DraftRecord, SubmissionRecord } from "./notes-client.storage.ts";
import type { NoteAction, NoteRead, NoteReason, NotesClient, NoteView } from "./notes-client.contracts.ts";
import { fenceNoteRecovery, noteCommandRecovery } from "./notes-client.recovery.ts";
import type { NotesRecoveryFeature, NotesRecoveryViewFields } from "./notes-recovery.contracts.ts";
import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";

interface NoteRecords extends NotesRecoveryViewFields {
  readonly projection: NoteView["projection"];
  readonly draft: DraftRecord | null;
  readonly submission: SubmissionRecord | null;
}

function submissionView(
  projection: NoteView["projection"], submission: SubmissionRecord | null,
  qualified: boolean,
): NoteView["submission"] {
  if (submission === null) { return null; }
  const observed = qualified && submission.state === "committed" && submission.acceptedRevision !== null &&
    projection !== null && projection.revision >= submission.acceptedRevision;
  return {
    requestId: submission.requestId, draftRevision: submission.draftRevision,
    title: submission.title, expectedRevision: submission.expectedRevision,
    state: submission.state, observation: observed ? "observed" : "not-observed",
  };
}

function availableActions(value: NoteRecords, supported: boolean, reason: NoteReason | null): NoteAction[] {
  const actions: NoteAction[] = ["read"];
  if (value.draft !== null) { actions.push("export"); }
  if (supported && (value.draft !== null || value.projection !== null)) { actions.push("edit"); }
  if (value.draft !== null && supported && reason === null) {
    if (value.submission?.state === "conflict") {
      if (value.projection !== null) { actions.push("review-conflict"); }
    } else { actions.push("submit"); }
  }
  return actions;
}

function noteView(
  noteId: string, value: NoteRecords, queue: Awaited<ReturnType<typeof inspectNoteQueue>>, version: 1 | 2,
): NoteView {
  const supported = value.draft === null || value.draft.format <= version;
  const reason: NoteReason | null = !supported ? { code: "notes.unsupported-version" }
    : queue.reason ?? (value.scopeRecovery?.admission.kind === "held" ? value.scopeRecovery.admission.reason : null)
      ?? (value.commandRecovery?.dispatch.kind === "held" ? value.commandRecovery.dispatch.reason : null)
      ?? (queue.pending || value.submission?.state === "pending-or-unknown"
      ? { code: "notes.pending-command" } : null);
  return {
    noteId, projection: value.projection,
    draft: value.draft === null ? null : {
      title: value.draft.title, revision: value.draft.revision,
      baseRevision: value.draft.baseRevision, annotation: value.draft.annotation,
    },
    submission: submissionView(value.projection, value.submission, value.scopeRecovery?.projectionContinuity !== "unconfirmed"),
    scopeRecovery: value.scopeRecovery, commandRecovery: value.commandRecovery,
    reason, actions: availableActions(value, supported, reason),
  };
}

export async function readNote(
  database: CommonPowerSyncDatabase, version: 1 | 2, inputId: string, guard: () => NoteReason | null,
  options: { readonly recovery?: NotesRecoveryFeature; readonly otherCommandTables?: readonly string[] } = {},
): Promise<NoteRead> {
  const { recovery, otherCommandTables } = options;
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
    const queue = await inspectNoteQueue(database, noteId, recovery !== undefined, otherCommandTables);
    const scopeRecovery = recovery?.current() ?? null;
    const commandRecovery = scopeRecovery !== null && value.submission !== null
      ? await noteCommandRecovery(database, noteId, value.submission, {
        scope: scopeRecovery, recoveryOnlyBinding: recovery?.recoveryOnlyBinding,
      }, queue.pending) : null;
    const afterRead = guard();
    return afterRead === null
      ? fenceNoteRecovery({ kind: "available", value: noteView(noteId, { ...value, scopeRecovery, commandRecovery }, queue, version) }, recovery?.current())
      : { kind: "unavailable", reason: afterRead };
  } catch (error) {
    return { kind: "unavailable", reason: guard() ?? (error instanceof NotesRecoveryFailure
      ? error.outcome.reason : { code: "notes.storage-unavailable" }) };
  }
}

export async function exportNoteDraft(
  database: CommonPowerSyncDatabase, version: 1 | 2, inputId: string, guard: () => NoteReason | null,
): ReturnType<NotesClient["exportDraft"]> {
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
}
