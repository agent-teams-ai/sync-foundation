import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { fstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { Pool } from "pg";
import { openPostgresAuthorityStore } from "live-module-updates/postgres";
import { createSyncPreparation } from "@agent-teams/sync-foundation/live";
import { routedPowerSyncEntry } from "@agent-teams/sync-foundation/get-modular";
import { createPowerSyncCommandRoute } from "@agent-teams/sync-foundation/powersync";
import { enqueue, openClient } from "./client.ts";
import { createNoteAuthoritySubmission, uploadOptions } from "./notes.ts";
import { parseNoteCommand, recoveryRecord } from "./notes-recovery.validation.ts";
import type { RenameIntent } from "./notes-command.contracts.ts";
import { startAuthority } from "./authority.ts";
import { candidate, domainId } from "./lmu.test-support.ts";

function requiredPath(name: string): string {
  const value = process.env[name];
  assert.ok(value !== undefined && isAbsolute(value), name + " requires an explicit absolute path");
  return value;
}

const root = requiredPath("SYNC_DURABLE_ROOT");
const output = requiredPath("SYNC_QUALIFICATION_OUTPUT");
const sourceRevision = process.env.SYNC_QUALIFICATION_SOURCE_SHA;
assert.ok(sourceRevision !== undefined && /^[0-9a-f]{40}$/u.test(sourceRevision));
const phase = process.argv[2];
assert.ok(phase === "publish" || phase === "reopen");
const first = phase === "publish";
const lockPath = join(root, "host.lock");

async function readEvidence(name: string): Promise<unknown> {
  const value: unknown = JSON.parse(await readFile(join(output, name), "utf8"));
  return value;
}

async function writeEvidence(name: string, value: unknown): Promise<void> {
  await writeFile(join(output, name), JSON.stringify(value) + "\n");
}

const intent: RenameIntent = first
  ? { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "original recovered effect" }
  : parseNoteCommand(await readEvidence("original-command.json"));

/** The selected native LMU profile must own the actual inherited flock descriptor. */
function inheritedLock() {
  const stat = statSync(lockPath, { bigint: true });
  const descriptors = readdirSync("/proc/self/fd").map(Number).filter(fd => {
    try {
      const other = fstatSync(fd, { bigint: true });
      return other.dev === stat.dev && other.ino === stat.ino;
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "EBADF") { return false; }
      throw error;
    }
  });
  assert.equal(descriptors.length, 1);
  const fd = descriptors[0];
  assert.ok(fd !== undefined);
  assert.match(readFileSync("/proc/self/fdinfo/" + String(fd), "utf8"),
    new RegExp("FLOCK\\s+ADVISORY\\s+WRITE\\s+" + String(process.pid) + "\\s", "u"));
  return { path: lockPath, fd };
}

async function nativeQueue(database: Awaited<ReturnType<typeof openClient>>) {
  const transaction = await database.getNextCrudTransaction();
  assert.ok(transaction);
  return transaction.crud.map(entry => ({ id: entry.id, table: entry.table, op: entry.op, opData: entry.opData }));
}

async function ownerEvidence(pool: Pool) {
  const rows = (await pool.query<{ title: string; revision: number }>(
    "SELECT title, revision FROM notes WHERE id = $1", [intent.noteId])).rows;
  assert.deepEqual(rows, [{ title: intent.title, revision: 2 }]);
  const receipts = (await pool.query<{ actor: string; request_id: string; fingerprint: string; status: string }>(
    "SELECT actor, request_id, fingerprint, status FROM command_receipts WHERE request_id = $1", [intent.requestId])).rows;
  assert.equal(receipts.length, 1);
  const receipt = receipts[0];
  assert.ok(receipt !== undefined);
  assert.equal(receipt.actor, "fixture-owner");
  assert.equal(receipt.status, "committed");
  return { rows, receipts };
}

async function assertPending(database: Awaited<ReturnType<typeof openClient>>) {
  assert.equal((await database.getAll("SELECT status FROM receipts WHERE id = ?", [intent.requestId])).length, 0);
  assert.deepEqual(await nativeQueue(database), await readEvidence("original-fifo.json"));
}

function prepareOwner(database: Awaited<ReturnType<typeof openClient>>, pool: Pool,
  receiver: Awaited<ReturnType<typeof startAuthority>>) {
  const prepared: string[] = [];
  const credentialReads: string[] = [];
  const submit = createNoteAuthoritySubmission(receiver.api, receiver.session);
  const preparation = createSyncPreparation(database, description => {
    prepared.push(description.generationId);
    return { entry: routedPowerSyncEntry, host: {
      routes: [createPowerSyncCommandRoute(uploadOptions(async command => {
        assert.equal(description.generationId, "B");
        assert.deepEqual(command, intent);
        const result = await submit(command);
        assert.equal(result, "committed");
        if (first) {
          await assertPending(database);
          await writeEvidence("owner-effect-before-kill.json", await ownerEvidence(pool));
          // The receiver committed; the connector cannot persist the local receipt or ACK the FIFO.
          process.kill(process.pid, "SIGKILL");
          throw new Error("Expected process death before returning the original receipt");
        }
        return result;
      }))],
      fetchCredentials() {
        credentialReads.push(description.generationId);
        return Promise.resolve(null);
      },
    } };
  });
  return { preparation, prepared, credentialReads };
}

/** Only this disposable worker owns these native resources. The preparation borrows the database. */
async function openOwner(cleanup: (() => Promise<void>)[]) {
  const connection = { host: join(root, "socket"), database: "postgres", user: "sync_fixture" };
  const store = await openPostgresAuthorityStore(connection);
  cleanup.unshift(() => store.close());
  await store.install();
  const pool = new Pool(connection);
  cleanup.unshift(() => pool.end());
  const receiver = await startAuthority(pool, "http://127.0.0.1:8080", randomBytes(32));
  cleanup.unshift(() => receiver.close());
  const database = await openClient(join(root, "client.sqlite"));
  cleanup.unshift(async () => { await database.close(); });
  const session = await store.open({ domainId, incarnation: "d19-durable-1", initial: candidate("A"),
    history: { maxAttempts: 4, maxBytes: 65536 }, lock: inheritedLock() });
  cleanup.unshift(async () => { assert.equal((await session.close()).complete, true); });
  const { preparation, prepared, credentialReads } = prepareOwner(database, pool, receiver);
  const attached = await session.attach({ preparation,
    compatibility: { check: ({ candidate: proposed }) => proposed.contract.id === domainId && proposed.contract.revision === "1"
      ? { status: "compatible" } : { status: "refused", reason: "incompatible" } },
    limits: { maxAttempts: 4, maxCandidates: 2, maxRetainedPredecessors: 2, maxActiveWork: 8 },
  });
  assert.equal(attached.status, "attached");
  return { pool, receiver, database, session, runtime: attached.runtime, prepared, credentialReads };
}

type Owner = Awaited<ReturnType<typeof openOwner>>;

async function publish(owner: Owner): Promise<never> {
  const { pool, database, session, runtime, prepared } = owner;
  assert.equal(session.inspect().ownerEpoch, "1");
  assert.deepEqual(prepared, ["A"]);
  const result = runtime.startUpdate({ attemptId: "to-B", candidate: candidate("B") });
  assert.equal(result.status, "started");
  assert.equal((await result.handle.completion).publication.status, "committed");
  assert.deepEqual(prepared, ["A", "B"]);
  const original = await session.original("to-B");
  assert.ok(original.status === "known" && original.receipt?.status === "committed");
  assert.equal(session.inspect().history.attempts, 1);
  await writeEvidence("original-publication.json", original);
  await writeEvidence("owner-before-kill.json", { pid: process.pid, owner: session.inspect(), prepared });
  await pool.query("INSERT INTO notes (id,owner_id,title,revision) VALUES ($1,$2,$3,1)",
    [intent.noteId, "fixture-owner", "before edit"]);
  await writeEvidence("original-command.json", intent);
  await enqueue(database, intent);
  await writeEvidence("original-fifo.json", await nativeQueue(database));
  await runtime.invoke("upload");
  throw new Error("Expected SIGKILL during the original upload");
}

async function recover(owner: Owner) {
  const { pool, receiver, database, session, runtime, prepared, credentialReads } = owner;
  const before = recoveryRecord(await readEvidence("owner-before-kill.json"));
  assert.equal(typeof before.pid, "number");
  assert.notEqual(before.pid, process.pid);
  // Acquisition advances the epoch; explicit reconciliation fences delayed writes once more.
  assert.equal(session.inspect().ownerEpoch, "2");
  const state = await session.reconcile();
  assert.equal(state.ownerEpoch, "3");
  assert.equal(state.head.generationId, "B");
  assert.equal(state.history.attempts, 1);
  assert.deepEqual(prepared, ["B"]);
  assert.deepEqual(await session.original("to-B"), await readEvidence("original-publication.json"));
  assert.deepEqual(await runtime.invoke("fetch-credentials"),
    { status: "returned", generationId: "B", value: { kind: "credentials", credentials: null } });
  assert.deepEqual(credentialReads, ["B"]);
  await assertPending(database);
  const committed = await readEvidence("owner-effect-before-kill.json");
  assert.deepEqual(await ownerEvidence(pool), committed);
  assert.deepEqual(await runtime.invoke("upload"), { status: "returned", generationId: "B", value: { kind: "uploaded" } });
  assert.equal(receiver.attempts.get(intent.requestId), 1);
  assert.equal(await database.getNextCrudTransaction(), null);
  assert.deepEqual(await database.getAll("SELECT status,accepted_revision FROM receipts WHERE id = ?", [intent.requestId]),
    [{ status: "committed", accepted_revision: 2 }]);
  assert.deepEqual(await ownerEvidence(pool), committed);
  return { sourceRevision, pid: process.pid, ownerEpoch: state.ownerEpoch, head: state.head, prepared,
    originalReceiptUnchanged: true, priorProcessKilled: true, publicationAckLost: false, businessEffectRecovery: true,
    originalFifoPreserved: true, ownerEffectUnchanged: true, localReceiptRecovered: true };
}

// Process lifetime is the discriminator, not a simulation with an in-memory authority.
const cleanup: (() => Promise<void>)[] = [];
const failures: unknown[] = [];
let recovered: Awaited<ReturnType<typeof recover>> | undefined;
try {
  const owner = await openOwner(cleanup);
  if (first) { await publish(owner); }
  else { recovered = await recover(owner); }
} catch (error) { failures.push(error); }
for (const close of cleanup) {
  try { await close(); } catch (error) { failures.push(error); }
}
if (failures.length !== 0) { throw new AggregateError(failures, "Durable Sync owner qualification failed"); }
assert.ok(recovered !== undefined);
await writeEvidence("reconstructed-owner.json", recovered);
