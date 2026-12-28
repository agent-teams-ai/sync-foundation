import type { CommonPowerSyncDatabase } from "@powersync/common";
import type { NotesAccess, NotesClient } from "./notes-client.contracts.ts";
import { createNotesClient as createPortableNotesClient } from "./notes-client.application.ts";
import type { NotesClientOptions } from "./notes-client.application.ts";

/** Browser/Node platform adapter; the Host retains database lifetime ownership. */
export function createNotesClient(
  database: CommonPowerSyncDatabase,
  access: NotesAccess,
  options: NotesClientOptions = {},
): NotesClient {
  return createPortableNotesClient(database, access, {
    ...options,
    createRequestId: async () => globalThis.crypto.randomUUID(),
  });
}
