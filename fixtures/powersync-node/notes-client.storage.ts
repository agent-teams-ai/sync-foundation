import { UpdateType } from "@powersync/common";
import type { CommonPowerSyncDatabase } from "@powersync/common";
import { commandSchemaVersion, maximumPendingCommands, maximumTitleLength } from "./notes-data.ts";
import type { NoteReason, NoteView } from "./notes-client.contracts.ts";

export type NotesReader = Pick<CommonPowerSyncDatabase, "getOptional" | "getAll">;
export type NotesWriter = NotesReader & Pick<CommonPowerSyncDatabase, "execute">;

export interface DraftRecord {
  readonly format: number;
  readonly title: string;
  readonly revision: number;
  readonly baseRevision: number;
  readonly annotation: string | null;
}

export interface SubmissionRecord {
  readonly requestId: string;
  readonly draftRevision: number;
  readonly title: string;
  readonly expectedRevision: number;
  readonly acceptedRevision: number | null;
  readonly state: "pending-or-unknown" | "committed" | "conflict" | "denied";
}

export const maximumNoteDrafts = 8;
export const isNoteId = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const isRevision = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function isTitle(value: unknown): value is string {
  return typeof value === "string" && value.length <= maximumTitleLength;
}

export async function readProjection(
  reader: NotesReader,
  noteId: string,
): Promise<NoteView["projection"]> {
  const row = await reader.getOptional<{ title: unknown; revision: unknown }>(
    "SELECT title, revision FROM notes WHERE id = ?",
    [noteId],
  );
  if (row === null) {
    return null;
  }
  if (!isTitle(row.title) || !isRevision(row.revision)) {
    throw new Error("Invalid stored note projection");
  }
  return { title: row.title, revision: row.revision };
}

export async function readDraft(
  reader: NotesReader,
  noteId: string,
  version: 1 | 2,
): Promise<DraftRecord | null> {
  const row = await reader.getOptional<{
    format_version: unknown;
    title: unknown;
    revision: unknown;
    base_revision: unknown;
    annotation: unknown;
  }>(
    `SELECT format_version, title, revision, base_revision, ${version === 2 ? "annotation" : "NULL AS annotation"}
      FROM note_drafts WHERE id = ?`,
    [noteId],
  );
  if (row === null) {
    return null;
  }
  if (
    !isRevision(row.format_version) ||
    !isTitle(row.title) ||
    !isRevision(row.revision) ||
    !isRevision(row.base_revision) ||
    !(row.annotation === null || typeof row.annotation === "string")
  ) {
    throw new Error("Invalid stored note draft");
  }
  return {
    format: row.format_version,
    title: row.title,
    revision: row.revision,
    baseRevision: row.base_revision,
    annotation: row.annotation,
  };
}

export async function readSubmission(
  reader: NotesReader,
  noteId: string,
): Promise<SubmissionRecord | null> {
  const row = await reader.getOptional<{
    id: unknown;
    draft_revision: unknown;
    submitted_title: unknown;
    expected_revision: unknown;
    accepted_revision: unknown;
    status: unknown;
  }>(
    "SELECT id, draft_revision, submitted_title, expected_revision, accepted_revision, status FROM receipts WHERE note_id = ? AND draft_revision IS NOT NULL ORDER BY admission_order DESC LIMIT 1",
    [noteId],
  );
  if (row === null) {
    return null;
  }
  if (
    typeof row.id !== "string" ||
    !isNoteId(row.id) ||
    !isRevision(row.draft_revision) ||
    !isTitle(row.submitted_title) ||
    !isRevision(row.expected_revision) ||
    !(row.accepted_revision === null || isRevision(row.accepted_revision)) ||
    (row.status !== "pending-or-unknown" &&
      row.status !== "committed" &&
      row.status !== "conflict" &&
      row.status !== "denied")
  ) {
    throw new Error("Invalid stored note receipt");
  }
  if (row.status === "committed" && row.accepted_revision !== row.expected_revision + 1) {
    throw new Error("Receipt violates the note owner's CAS revision rule");
  }
  return {
    requestId: row.id,
    draftRevision: row.draft_revision,
    title: row.submitted_title,
    expectedRevision: row.expected_revision,
    acceptedRevision: row.accepted_revision,
    state: row.status,
  };
}

export async function readAdmission(
  reader: NotesReader,
  noteId: string,
  revision: number,
  resolution: { readonly requestId: string; readonly observedRevision: number } | null,
): Promise<string | null> {
  const rows = await reader.getAll<{ id: unknown }>(
    "SELECT id FROM receipts WHERE note_id = ? AND draft_revision = ? AND resolution_of IS ? AND (? IS NULL OR expected_revision = ?)",
    [
      noteId,
      revision,
      resolution?.requestId ?? null,
      resolution?.observedRevision ?? null,
      resolution?.observedRevision ?? null,
    ],
  );
  if (rows.length === 0) {
    return null;
  }
  const row = rows[0];
  if (rows.length !== 1 || row === undefined || typeof row.id !== "string" || !isNoteId(row.id)) {
    throw new Error("Invalid saved note admission identity");
  }
  return row.id;
}

export async function inspectNoteQueue(
  database: CommonPowerSyncDatabase,
  noteId: string,
  recovery = false,
  otherCommandTables: readonly string[] = [],
) {
  const stats = await database.getUploadQueueStats();
  const batch = await database.getCrudBatch(maximumPendingCommands);
  let reason: NoteReason | null = null;
  const first = batch?.crud[0];
  if (first !== undefined) {
    if (
      (first.table !== "command_intents" && !otherCommandTables.includes(first.table)) ||
      first.op !== UpdateType.PUT ||
      first.opData === undefined
    ) {
      reason = { code: "notes.invalid-input" };
    } else if (first.table === "command_intents") {
      const storedVersion: unknown = first.opData.schema_version;
      if (
        storedVersion !== undefined &&
        storedVersion !== null &&
        storedVersion !== commandSchemaVersion &&
        !(recovery && storedVersion === 2)
      ) {
        reason = { code: "notes.unsupported-version" };
      }
    }
  }
  return {
    count: stats.count,
    pending:
      batch?.crud.some(
        (entry) =>
          entry.table === "command_intents" &&
          typeof entry.opData?.note_id === "string" &&
          entry.opData.note_id.toLowerCase() === noteId,
      ) ?? false,
    reason,
  };
}
