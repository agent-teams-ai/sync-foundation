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
import { createNotesClient } from "./notes-client.ts";
import { parseNoteCommand, recoveryRecord } from "./notes-recovery.validation.ts";
import type { RenameIntent } from "./notes-command.contracts.ts";
import { startAuthority } from "./authority.ts";
import { candidate, domainId } from "./lmu.test-support.ts";
import { startPublicationProxy } from "./publication-proxy.test-support.ts";
import type { FaultObservation } from "./publication-proxy.test-support.ts";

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
const lostPublication = process.env.SYNC_DURABLE_LOST_PUBLICATION === "1";
const scenarioDomain = lostPublication ? domainId + "/lost-publication" : domainId;
const lockPath = join(root, lostPublication ? "host-lost-publication.lock" : "host.lock");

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
  receiver: Awaited<ReturnType<typeof startAuthority>>, armPublication?: () => void) {
  const prepared: string[] = [];
  const credentialReads: string[] = [];
  const deniedRequests: string[] = [];
  const submit = createNoteAuthoritySubmission(receiver.api, receiver.session, () => { deniedRequests.push("access-denied"); });
  const preparation = createSyncPreparation(database, description => {
    prepared.push(description.generationId);
    // LMU durable preparation has already reserved this original before loading B.
    if (description.generationId === "B") { armPublication?.(); }
    return { entry: routedPowerSyncEntry, host: {
      routes: [createPowerSyncCommandRoute(uploadOptions(async command => {
        assert.equal(description.generationId, "B");
        assert.deepEqual(command, intent);
        const result = await submit(command);
        assert.equal(result, "committed");
        if (first && !lostPublication) {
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
  return { preparation, prepared, credentialReads, deniedRequests };
}

/** Only this disposable worker owns these native resources. The preparation borrows the database. */
async function openOwner(cleanup: (() => Promise<void>)[]) {
  const connection = { host: join(root, "socket"), database: "postgres", user: "sync_fixture" };
  const proxy = lostPublication && first ? await startPublicationProxy(connection.host) : undefined;
  if (proxy !== undefined) { cleanup.unshift(() => proxy.close()); }
  const fault = proxy === undefined ? undefined : Promise.withResolvers<FaultObservation>();
  const store = await openPostgresAuthorityStore(proxy === undefined ? connection : { ...connection, host: proxy.host, port: proxy.port });
  cleanup.unshift(() => store.close());
  await store.install();
  const pool = new Pool(connection);
  cleanup.unshift(() => pool.end());
  const receiver = await startAuthority(pool, "http://127.0.0.1:8080", randomBytes(32));
  cleanup.unshift(() => receiver.close());
  const database = await openClient(join(root, lostPublication ? "client-lost-publication.sqlite" : "client.sqlite"));
  cleanup.unshift(async () => { await database.close(); });
  const session = await store.open({ domainId: scenarioDomain, incarnation: "d19-durable-1", initial: candidate("A"),
    history: { maxAttempts: 4, maxBytes: 65536 }, lock: inheritedLock() });
  cleanup.unshift(async () => { assert.equal((await session.close()).complete, true); });
  const notes = createNotesClient(database, receiver.readAccess(receiver.session).access);
  cleanup.unshift(() => notes.close());
  const { preparation, prepared, credentialReads, deniedRequests } = prepareOwner(database, pool, receiver,
    proxy === undefined || fault === undefined ? undefined : () => {
      void proxy.arm().then(fault.resolve, fault.reject);
    });
  const attached = await session.attach({ preparation,
    compatibility: { check: ({ candidate: proposed }) => proposed.contract.id === domainId && proposed.contract.revision === "1"
      ? { status: "compatible" } : { status: "refused", reason: "incompatible" } },
    limits: { maxAttempts: 4, maxCandidates: 2, maxRetainedPredecessors: 2, maxActiveWork: 8 },
  });
  assert.equal(attached.status, "attached");
  return { pool, receiver, database, notes, session, runtime: attached.runtime, prepared, credentialReads, deniedRequests, fault };
}

type Owner = Awaited<ReturnType<typeof openOwner>>;

const newerDraft = { title: "newer unsent edit", revision: 2, base_revision: 1, format_version: 2 };
async function retainedDraft(database: Owner["database"]) {
  return database.getAll("SELECT title, revision, base_revision, format_version FROM note_drafts WHERE id = ?", [intent.noteId]);
}

async function seedOriginal(owner: Owner) {
  const { pool, database, notes } = owner;
  await pool.query("INSERT INTO notes (id,owner_id,title,revision) VALUES ($1,$2,$3,1)",
    [intent.noteId, "fixture-owner", "before edit"]);
  await writeEvidence("original-command.json", intent);
  // This socket-only profile starts from an already retained local draft,
  // not a simulated replicated projection. The newer edit uses the real
  // Notes use case while the immutable original is in the native FIFO.
  await database.execute("INSERT INTO note_drafts (id,format_version,title,revision,base_revision) VALUES (?,2,?,1,1)",
    [intent.noteId, intent.title]);
  await enqueue(database, intent);
  assert.deepEqual(await notes.saveDraft({ noteId: intent.noteId, title: newerDraft.title, expectedDraftRevision: 1 }),
    { kind: "saved", revision: 2 });
  assert.deepEqual(await retainedDraft(database), [newerDraft]);
  await writeEvidence("retained-draft.json", await retainedDraft(database));
  await writeEvidence("original-fifo.json", await nativeQueue(database));
}

async function assertUnsent(pool: Pool) {
  assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [intent.noteId])).rows,
    [{ title: "before edit", revision: 1 }]);
  assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = $1", [intent.requestId])).rowCount, 0);
}

/** Observe real durable publication independently while the LMU response is retained on its wire. */
async function publishWithoutAcknowledgement(owner: Owner): Promise<never> {
  const { pool, database, session, runtime, prepared, fault } = owner;
  assert.ok(fault !== undefined);
  assert.equal(session.inspect().ownerEpoch, "1");
  assert.deepEqual(prepared, ["A"]);
  await seedOriginal(owner);
  const result = runtime.startUpdate({ attemptId: "to-B", candidate: candidate("B") });
  assert.equal(result.status, "started");
  const observation = await Promise.race([fault.promise, result.handle.completion.then(() => {
    throw new Error("Publication completion escaped the readback fault");
  })]);
  assert.deepEqual(observation, { fault: "held-publish-readback", commitObserved: true, commitReplyForwarded: true });
  const rows = (await pool.query<{ document: unknown }>(
    "SELECT document FROM lmu_authority_domains_v1 WHERE domain_id = $1", [scenarioDomain])).rows;
  assert.equal(rows.length, 1);
  const state = recoveryRecord(rows[0]?.document);
  assert.equal(state.epoch, "1");
  assert.equal(recoveryRecord(state.head).generationId, "B");
  const originals: unknown = state.originals;
  assert.ok(Array.isArray(originals) && originals.length === 1);
  const original = recoveryRecord(originals[0]);
  assert.equal(original.disposition, "completed");
  assert.equal(recoveryRecord(original.request).attemptId, "to-B");
  const receipt = recoveryRecord(original.receipt);
  assert.equal(receipt.status, "committed");
  assert.deepEqual(receipt.head, state.head);
  assert.deepEqual(receipt.request, original.request);
  assert.deepEqual(prepared, ["A", "B"]);
  // The Host still has only its old canonical projection: COMMIT is durable,
  // but the producer's actual readback has not reached LMU's publication port.
  assert.equal(session.inspect().head.generationId, "A");
  assert.ok(session.inspect().uncertainMutations > 0);
  await assertPending(database);
  await assertUnsent(pool);
  await writeEvidence("original-publication.json", { status: "known", request: original.request,
    disposition: original.disposition, receipt: original.receipt });
  await writeEvidence("owner-before-kill.json", { pid: process.pid, owner: session.inspect(), prepared });
  await writeEvidence("publication-wire-fault.json", observation);
  process.kill(process.pid, "SIGKILL");
  throw new Error("Expected process death before publication acknowledgement");
}

async function publish(owner: Owner): Promise<never> {
  const { session, runtime, prepared } = owner;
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
  await seedOriginal(owner);
  await runtime.invoke("upload");
  throw new Error("Expected SIGKILL during the original upload");
}

async function recover(owner: Owner) {
  const { pool, receiver, database, session, runtime, prepared, credentialReads, deniedRequests } = owner;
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
  assert.deepEqual(await session.original("never-admitted"), { status: "unknown" });
  assert.deepEqual(await runtime.invoke("fetch-credentials"),
    { status: "returned", generationId: "B", value: { kind: "credentials", credentials: null } });
  assert.deepEqual(credentialReads, ["B"]);
  await assertPending(database);
  const committed = lostPublication ? undefined : await readEvidence("owner-effect-before-kill.json");
  if (lostPublication) { await assertUnsent(pool); }
  else { assert.deepEqual(await ownerEvidence(pool), committed); }
  assert.deepEqual(await retainedDraft(database), [newerDraft]);
  assert.deepEqual(await retainedDraft(database), await readEvidence("retained-draft.json"));
  // Reconstructing B/its lease is not authorization. The real HTTP receiver
  // must refuse the same original under revoked access, before any effect.
  receiver.setSessionAccess(receiver.session, { allowed: false });
  const refused = await runtime.invoke("upload");
  assert.equal(refused.status, "failed");
  assert.equal(refused.generationId, "B");
  assert.deepEqual(deniedRequests, ["access-denied"]);
  assert.equal(receiver.attempts.has(intent.requestId), false);
  await assertPending(database);
  assert.deepEqual(await retainedDraft(database), [newerDraft]);
  if (lostPublication) { await assertUnsent(pool); }
  else { assert.deepEqual(await ownerEvidence(pool), committed); }
  // Explicit fixture owner admission restores access, not the LMU lease.
  receiver.setSessionAccess(receiver.session, { allowed: true });
  assert.deepEqual(await runtime.invoke("upload"), { status: "returned", generationId: "B", value: { kind: "uploaded" } });
  assert.equal(receiver.attempts.get(intent.requestId), 1);
  assert.deepEqual(await retainedDraft(database), [newerDraft]);
  assert.equal(await database.getNextCrudTransaction(), null);
  assert.deepEqual(await database.getAll("SELECT status,accepted_revision FROM receipts WHERE id = ?", [intent.requestId]),
    [{ status: "committed", accepted_revision: 2 }]);
  const settled = await ownerEvidence(pool);
  if (!lostPublication) { assert.deepEqual(settled, committed); }
  return { sourceRevision, pid: process.pid, ownerEpoch: state.ownerEpoch, head: state.head, prepared,
    originalReceiptUnchanged: true, priorProcessKilled: true, publicationAckLost: lostPublication,
    businessEffectRecovery: !lostPublication, originalFifoPreserved: true,
    ownerEffectUnchanged: !lostPublication, noReplayBeforeExplicitUpload: lostPublication, localReceiptRecovered: true,
    revokedReceiverRefusedBeforeEffect: true, newerDraftPreserved: true, unknownPublicationOriginalNotFabricated: true };
}

// Process lifetime is the discriminator, not a simulation with an in-memory authority.
const cleanup: (() => Promise<void>)[] = [];
const failures: unknown[] = [];
let recovered: Awaited<ReturnType<typeof recover>> | undefined;
try {
  const owner = await openOwner(cleanup);
  if (first) {
    if (lostPublication) { await publishWithoutAcknowledgement(owner); }
    else { await publish(owner); }
  }
  else { recovered = await recover(owner); }
} catch (error) { failures.push(error); }
for (const close of cleanup) {
  try { await close(); } catch (error) { failures.push(error); }
}
if (failures.length !== 0) { throw new AggregateError(failures, "Durable Sync owner qualification failed"); }
assert.ok(recovered !== undefined);
await writeEvidence("reconstructed-owner.json", recovered);
