import { PowerSyncDatabase } from "@powersync/node";
import { createNotesSchema } from "./notes.ts";

export { connector, enqueue, uploadOne } from "./notes.ts";
export type { RenameIntent, Outcome } from "./notes.ts";

export async function openClient(filename: string, version: 1 | 2 = 2) {
  const db = new PowerSyncDatabase({
    schema: createNotesSchema(version),
    database: { dbFilename: filename, implementation: { type: "better-sqlite3" } },
  });
  await db.init();
  return db;
}
