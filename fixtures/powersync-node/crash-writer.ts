import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { enqueue, openClient } from "./client.ts";

// Disposable child process: the parent terminates it after SQLite commits.
const [filename, requestId, noteId] = process.argv.slice(2);
assert.ok(filename !== undefined && requestId !== undefined && noteId !== undefined);
assert.ok(process.send !== undefined);
const database = await openClient(filename);
await enqueue(database, { requestId, noteId, expectedRevision: 1, title: "process crash edit" });
process.send("queued");
await sleep(60_000);
await database.close();
