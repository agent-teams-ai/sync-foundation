import type { NoteRead, NotesClient } from "./notes-client.contracts.ts";
import type { NotesProjectionRead, NotesReader } from "./notes-reader.contracts.ts";

function projection(value: NoteRead): NotesProjectionRead {
  return value.kind === "unavailable"
    ? { ...value, source: "unavailable", freshness: "unconfirmed" }
    : {
        kind: "available",
        source: "cached",
        freshness: "replication-unconfirmed",
        noteId: value.value.noteId,
        projection: value.value.projection,
      };
}

/** Borrow the actual client. Its existing authoring and lifecycle remain with its Host. */
export function cachedNotesReader(client: Pick<NotesClient, "read" | "watch">): NotesReader {
  return {
    read: async (noteId) => projection(await client.read(noteId)),
    watch: (noteId, changed) =>
      client.watch(noteId, (value) => {
        changed(projection(value));
      }),
  };
}
