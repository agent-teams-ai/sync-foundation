import { PowerSyncDatabase, WASQLiteVFS } from "@powersync/web";
import { connector, enqueue, schema } from "./notes.ts";
import type { RenameIntent } from "./notes.ts";

export interface BrowserFixture {
  readonly open: () => Promise<void>;
  readonly close: () => Promise<void>;
  readonly connect: (session: string) => Promise<void>;
  readonly enqueue: (intent: RenameIntent) => Promise<void>;
  readonly notes: () => Promise<readonly { id: string; title: string; revision: number }[]>;
  readonly receipts: () => Promise<readonly { id: string; status: string }[]>;
  readonly pending: () => Promise<boolean>;
}

let database: PowerSyncDatabase | undefined;
function current(): PowerSyncDatabase {
  if (database === undefined) { throw new Error("Browser database not open"); }
  return database;
}

const syncFixture: BrowserFixture = {
  async open() {
    if (database !== undefined) { throw new Error("Already open"); }
    database = new PowerSyncDatabase({
      schema,
      database: {
        dbFilename: "sync-qualification.sqlite",
        vfs: WASQLiteVFS.SimpleOpfsVFS,
        enableMultiTabs: false,
      },
    });
    await database.init();
  },
  async close() {
    await current().close();
    database = undefined;
  },
  async connect(session) {
    await current().connect(connector(globalThis.location.origin, session));
  },
  async enqueue(intent) {
    await enqueue(current(), intent);
  },
  async notes() {
    return current().getAll("SELECT id, title, revision FROM notes");
  },
  async receipts() {
    return current().getAll("SELECT id, status FROM receipts");
  },
  async pending() {
    return (await current().getNextCrudTransaction()) !== null;
  },
};
Object.assign(globalThis, { syncFixture });
