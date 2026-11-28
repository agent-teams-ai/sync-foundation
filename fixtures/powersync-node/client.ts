import { PowerSyncDatabase } from "@powersync/node";
import { schema } from "./notes.ts";

export { connector, enqueue, uploadOne } from "./notes.ts";
export type { RenameIntent, Outcome } from "./notes.ts";

export async function openClient(filename: string) {
  const db = new PowerSyncDatabase({
    schema,
    database: { dbFilename: filename, implementation: { type: "better-sqlite3" } },
  });
  await db.init();
  return db;
}
