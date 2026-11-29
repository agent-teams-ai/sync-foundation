import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { Pool } from "pg";
import { startAuthority } from "./authority.ts";
import { openClient } from "./client.ts";
import { connector } from "./notes.ts";
import { createNotesClient } from "./notes-client.ts";
import type { NotesAccess } from "./notes-client.contracts.ts";
import { eventually } from "./replication.test-support.ts";

const access: NotesAccess = {
  current: () => ({ kind: "allowed", expiresAt: Date.now() + 60_000 }),
  subscribe: () => () => {},
};

export async function serviceFixture(t: TestContext) {
  const key = process.env.PS_CLIENT_AUTH_KEY;
  assert.ok(key !== undefined && key.length > 0, "Run the disposable service fixture");
  const cleanup: (() => Promise<void>)[] = [];
  t.after(async () => {
    const failures: unknown[] = [];
    for (const close of cleanup.toReversed()) {
      try { await close(); } catch (error) { failures.push(error); }
    }
    if (failures.length !== 0) { throw new AggregateError(failures, "Reference flow cleanup failed"); }
  });
  const root = await mkdtemp(join(tmpdir(), "sync-reference-flows-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture" });
  cleanup.push(() => pool.end());
  const authority = await startAuthority(pool, "http://127.0.0.1:8080", Buffer.from(key, "base64url"));
  cleanup.push(() => authority.close());
  const transport = connector(authority.api, authority.session);
  return {
    pool, authority, transport,
    device: async (name: string) => {
      const database = await openClient(join(root, name + ".sqlite"));
      const notes = createNotesClient(database, access);
      const close = async () => {
        await notes.close();
        if (!database.closed) { await database.close(); }
      };
      cleanup.push(close);
      return { database, notes, close };
    },
  };
}

export type ServiceDevice = Awaited<ReturnType<Awaited<ReturnType<typeof serviceFixture>>["device"]>>;

export async function observeRevision(device: ServiceDevice, noteId: string, revision: number, title: string) {
  await eventually(async () => (await device.database.getAll(
    "SELECT id FROM notes WHERE id = ? AND revision = ? AND title = ?", [noteId, revision, title])).length === 1,
  "replicated revision " + String(revision));
}

export async function queuedEntries(device: ServiceDevice) {
  const batch = await device.database.getCrudBatch(8);
  return batch?.crud.map((entry) => ({ id: entry.id, table: entry.table, op: entry.op, opData: entry.opData })) ?? [];
}

export async function queueIds(device: ServiceDevice) {
  return (await queuedEntries(device)).map((entry) => entry.id);
}
