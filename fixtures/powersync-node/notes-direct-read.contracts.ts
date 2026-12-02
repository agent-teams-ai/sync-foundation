import type { NotesAccess } from "./notes-client.contracts.ts";

/** Issued by the existing Notes session owner, never accepted from an HTTP payload. */
export interface NotesDirectReadAccess {
  readonly actorId: string;
  readonly targetId: string;
  readonly access: NotesAccess;
}
