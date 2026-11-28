import { PowerSyncDatabase, WASQLiteVFS } from "@powersync/web";
import { connector, enqueue, schema } from "./notes.ts";
import type { RenameIntent } from "./notes.ts";

export interface BrowserFixture {
  readonly open: (account: "owner" | "other", session: string) => Promise<void>;
  readonly close: () => Promise<void>;
  readonly connect: () => Promise<void>;
  readonly enqueue: (intent: RenameIntent) => Promise<void>;
  readonly notes: () => Promise<readonly { id: string; title: string; revision: number }[]>;
  readonly receipts: () => Promise<readonly { id: string; status: string }[]>;
  readonly pending: () => Promise<boolean>;
}

let database: PowerSyncDatabase | undefined;
let session: string | undefined;
function current(): PowerSyncDatabase {
  if (database === undefined) { throw new Error("Browser database not open"); }
  return database;
}

const syncFixture: BrowserFixture = {
  async open(account, credentials) {
    if (database !== undefined) { throw new Error("Already open"); }
    session = credentials;
    database = new PowerSyncDatabase({
      schema,
      database: {
        dbFilename: `sync-qualification-${account}.sqlite`,
        vfs: WASQLiteVFS.SimpleOpfsVFS,
        enableMultiTabs: false,
      },
    });
    await database.init();
  },
  async close() {
    await current().close();
    database = undefined;
    session = undefined;
  },
  async connect() {
    if (session === undefined) { throw new Error("Browser account is not open"); }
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
