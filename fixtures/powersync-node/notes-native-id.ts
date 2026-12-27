import { isNoteId } from "./notes-client.storage.ts";
import type { NotesRequestId } from "./notes-client.application.ts";

/** The platform root lends the current PowerSync transaction, not another handle. */
export const nativeNotesRequestId: NotesRequestId = async (reader) => {
  const row = await reader.getOptional<{ id: unknown }>("SELECT uuid() AS id");
  if (row === null || !isNoteId(row.id)) {
    throw new Error("Native request identity unavailable");
  }
  return row.id;
};
