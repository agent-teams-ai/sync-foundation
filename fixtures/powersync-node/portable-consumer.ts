import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { settleUpload } from "@agent-teams/sync-foundation";

// The packed runner copies only this strictly checked Host into a separate
// installation containing the portable SDK and no optional adapter packages.
const database = new DatabaseSync("direct.sqlite");
database.exec("CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL); CREATE TABLE receipts (id TEXT PRIMARY KEY, status TEXT NOT NULL);");
database.prepare("INSERT INTO notes VALUES (?, ?, 1)").run("note", "original");
const command = { requestId: "direct-request", title: "local offline edit" };
let acknowledged = false;
try {
  await settleUpload({
    command,
    async complete() {
      assert.equal(database.prepare("SELECT status FROM receipts WHERE id = ?").get(command.requestId)?.status, "committed");
      acknowledged = true;
    },
  }, {
    async submit(value) {
      database.exec("BEGIN");
      try {
        database.prepare("UPDATE notes SET title = ?, revision = revision + 1 WHERE id = ?").run(value.title, "note");
        database.prepare("INSERT INTO receipts VALUES (?, ?)").run(value.requestId, "committed");
        database.exec("COMMIT");
        return "committed";
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    async persistReceipt(value, status) {
      assert.equal(database.prepare("SELECT status FROM receipts WHERE id = ?").get(value.requestId)?.status, status);
    },
  });
  assert.equal(acknowledged, true);
} finally {
  database.close();
}

const reopened = new DatabaseSync("direct.sqlite");
try {
  assert.equal(reopened.prepare("SELECT title FROM notes WHERE id = ?").get("note")?.title, command.title);
  assert.equal(reopened.prepare("SELECT revision FROM notes WHERE id = ?").get("note")?.revision, 2);
  assert.equal(reopened.prepare("SELECT status FROM receipts WHERE id = ?").get(command.requestId)?.status, "committed");
} finally {
  reopened.close();
}
await assert.rejects(import("@powersync/common"), { code: "ERR_MODULE_NOT_FOUND" });
await assert.rejects(import("@get-modular/assembly"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("live-module-updates"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("@get-modular/resources"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("@agent-teams/sync-foundation/dist/index.js"),
  { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
assert.throws(() => import.meta.resolve("@agent-teams/sync-foundation/src/index.ts"),
  { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
assert.throws(() => import.meta.resolve("@agent-teams/sync-contracts/dist/index.js"),
  { code: "ERR_MODULE_NOT_FOUND" });
assert.doesNotThrow(() => import.meta.resolve("@agent-teams/sync-foundation/contracts"));
assert.throws(() => import.meta.resolve("@agent-teams/engineering-foundation"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("node-or-bun"), { code: "ERR_MODULE_NOT_FOUND" });
