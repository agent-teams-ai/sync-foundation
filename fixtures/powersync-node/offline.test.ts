import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createPowerSyncConnector, createPowerSyncUploader } from "@agent-teams/sync-foundation/powersync";
import type { PowerSyncConnectorOptions } from "@agent-teams/sync-foundation/powersync";
import { enqueue, openClient, uploadOne } from "./client.ts";
import { uploadOptions } from "./notes.ts";
import type { Outcome, RenameIntent } from "./notes-command.contracts.ts";

await test("native PowerSync persists queued intent across reopen and retains unknown outcomes", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-native-"));
  const filename = join(root, "device.db");
  const intent = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "offline" };
  let db = await openClient(filename);
  try {
    await enqueue(db, intent);
    await assert.rejects(uploadOne(db, async (actual) => {
      assert.deepEqual(actual, intent);
      throw new Error("transport lost");
    }), /transport lost/);
    assert.equal((await db.getAll("SELECT * FROM receipts")).length, 0);
    await db.close();
    db = await openClient(filename);
    await uploadOne(db, async (actual) => {
      assert.deepEqual(actual, intent);
      return "committed";
    });
    assert.deepEqual(await db.getAll("SELECT id, status FROM receipts"), [
      { id: intent.requestId, status: "committed" },
    ]);
    assert.equal(await db.getNextCrudTransaction(), null);
  } finally {
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("public PowerSync options methods retain their receiver through credentials and native settlement", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-option-methods-"));
  const db = await openClient(join(root, "device.db"));
  const intent = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "method receiver" };
  const phases: string[] = [];
  const notes = uploadOptions(async () => "committed");
  const options: PowerSyncConnectorOptions<RenameIntent, Outcome> = {
    table: notes.table,
    decode(requestId, payload) {
      assert.equal(this, options);
      assert.equal(this.table, "command_intents");
      phases.push("decode");
      return notes.decode(requestId, payload);
    },
    async submit(command) {
      assert.equal(this, options);
      assert.equal(this.table, "command_intents");
      assert.deepEqual(command, intent);
      phases.push("submit");
      return "committed";
    },
    async persistReceipt(database, command, receipt) {
      assert.equal(this, options);
      assert.equal(this.table, "command_intents");
      phases.push("persist");
      await notes.persistReceipt(database, command, receipt);
    },
    async fetchCredentials() {
      assert.equal(this, options);
      assert.equal(this.table, "command_intents");
      phases.push("credentials");
      return null;
    },
  };
  try {
    await enqueue(db, intent);
    assert.equal(await createPowerSyncConnector(options).fetchCredentials(), null);
    await createPowerSyncUploader(options)(db);
    assert.deepEqual(phases, ["credentials", "decode", "submit", "persist"]);
    assert.deepEqual(await db.getAll("SELECT id, status FROM receipts"), [{ id: intent.requestId, status: "committed" }]);
    assert.equal(await db.getNextCrudTransaction(), null);
  } finally {
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("native queue survives SIGKILL after durable enqueue without orderly close", { timeout: 30_000 }, async (context) => {
  const root = await mkdtemp(join(tmpdir(), "sync-crash-"));
  const filename = join(root, "device.db");
  const requestId = randomUUID();
  const noteId = randomUUID();
  // This test owns the IPC durable-enqueue handshake and intentional SIGKILL
  // witness. node-or-bun's finite process contract has no IPC/crash control;
  // the observed exit and forced cleanup remain with this specialized owner.
  const child = fork(fileURLToPath(new URL("./crash-writer.ts", import.meta.url)), [filename, requestId, noteId], {
    signal: context.signal,
    killSignal: "SIGKILL",
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const exited = new Promise<string | null>((resolve) => { child.once("exit", (_code, signal) => { resolve(signal); }); });
  try {
    await new Promise<void>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", () => { reject(new Error("Writer exited before enqueue acknowledgement")); });
      child.once("message", (message: unknown) => {
        if (message === "queued") { resolve(); } else { reject(new Error("Unexpected writer message")); }
      });
    });
    assert.equal(child.kill("SIGKILL"), true);
    assert.equal(await exited, "SIGKILL");
    const db = await openClient(filename);
    try {
      assert.ok(await db.getNextCrudTransaction(), "committed SQLite queue survived process death");
      await uploadOne(db, async (actual) => {
        assert.deepEqual(actual, { requestId, noteId, expectedRevision: 1, title: "process crash edit" });
        return "committed";
      });
      assert.deepEqual(await db.getAll("SELECT id, status FROM receipts"), [{ id: requestId, status: "committed" }]);
      assert.equal(await db.getNextCrudTransaction(), null);
    } finally {
      await db.close();
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); }
    await exited;
    await rm(root, { recursive: true, force: true });
  }
});
