import type { CommonPowerSyncDatabase } from "@powersync/common";
import { maximumTitleLength } from "./notes-data.ts";
import {
  isNoteId,
  isRevision,
  maximumNoteDrafts,
  readDraft,
  readProjection,
  readSubmission,
} from "./notes-client.storage.ts";
import type { DraftRecord, NotesWriter } from "./notes-client.storage.ts";
import type { DraftSave, NoteReason, NotesClient } from "./notes-client.contracts.ts";
import type { NotesRecoveryScope } from "./notes-recovery.contracts.ts";

interface DraftWrite {
  readonly noteId: string;
  readonly title: string;
  readonly revision: number;
  readonly version: 1 | 2;
}

async function createDraft(
  tx: NotesWriter,
  draft: DraftWrite,
  guard: () => NoteReason | null,
): Promise<DraftSave> {
  const count = await tx.getOptional<{ value: number }>(
    "SELECT COUNT(*) AS value FROM note_drafts",
  );
  if (count === null || count.value >= maximumNoteDrafts) {
    return { kind: "refused", reason: { code: "notes.draft-capacity" } };
  }
  const projection = await readProjection(tx, draft.noteId);
  if (projection === null) {
    return { kind: "refused", reason: { code: "notes.projection-unavailable" } };
  }
  const beforeWrite = guard();
  if (beforeWrite !== null) {
    return { kind: "refused", reason: beforeWrite };
  }
  await tx.execute(
    "INSERT INTO note_drafts (id, format_version, title, revision, base_revision) VALUES (?, ?, ?, ?, ?)",
    [draft.noteId, draft.version, draft.title, draft.revision, projection.revision],
  );
  return { kind: "saved", revision: draft.revision };
}

async function updateDraft(
  tx: NotesWriter,
  previousDraft: DraftRecord,
  draft: DraftWrite,
  guard: () => NoteReason | null,
  recovery?: NotesRecoveryScope,
): Promise<DraftSave> {
  let baseRevision = previousDraft.baseRevision;
  const previous = await readSubmission(tx, draft.noteId);
  if (previous?.state === "committed" && previous.draftRevision === previousDraft.revision) {
    const projection = await readProjection(tx, draft.noteId);
    // Only a new edit of this already observed own submission starts from its
    // accepted base. Earlier unsent work and foreign updates retain their base.
    if (
      projection !== null &&
      projection.revision === previous.acceptedRevision &&
      projection.title === previous.title &&
      recovery?.current().projectionContinuity !== "unconfirmed"
    ) {
      baseRevision = projection.revision;
    }
  }
  const beforeWrite = guard();
  if (beforeWrite !== null) {
    return { kind: "refused", reason: beforeWrite };
  }
  await tx.execute(
    "UPDATE note_drafts SET format_version = ?, title = ?, revision = ?, base_revision = ? WHERE id = ?",
    [draft.version, draft.title, draft.revision, baseRevision, draft.noteId],
  );
  return { kind: "saved", revision: draft.revision };
}

export async function saveNoteDraft(
  database: CommonPowerSyncDatabase,
  version: 1 | 2,
  input: Parameters<NotesClient["saveDraft"]>[0],
  guard: () => NoteReason | null,
  recovery?: NotesRecoveryScope,
): Promise<DraftSave> {
  if (
    !isNoteId(input.noteId) ||
    typeof input.title !== "string" ||
    input.title.length > maximumTitleLength ||
    !Number.isSafeInteger(input.expectedDraftRevision) ||
    input.expectedDraftRevision < 0
  ) {
    return { kind: "refused", reason: { code: "notes.invalid-input" } };
  }
  const noteId = input.noteId.toLowerCase();
  return database.writeTransaction(async (tx): Promise<DraftSave> => {
    const denied = guard();
    if (denied !== null) {
      return { kind: "refused", reason: denied };
    }
    const draft = await readDraft(tx, noteId, version);
    const afterRead = guard();
    if (afterRead !== null) {
      return { kind: "refused", reason: afterRead };
    }
    if (draft !== null && draft.format > version) {
      return { kind: "refused", reason: { code: "notes.unsupported-version" } };
    }
    if ((draft?.revision ?? 0) !== input.expectedDraftRevision) {
      return {
        kind: "refused",
        reason: { code: "notes.stale-draft", currentRevision: draft?.revision ?? 0 },
      };
    }
    const revision = input.expectedDraftRevision + 1;
    if (!isRevision(revision)) {
      return { kind: "refused", reason: { code: "notes.invalid-input" } };
    }
    const next: DraftWrite = { noteId, title: input.title, revision, version };
    return draft === null
      ? createDraft(tx, next, guard)
      : updateDraft(tx, draft, next, guard, recovery);
  });
}
