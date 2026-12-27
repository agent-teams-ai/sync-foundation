import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { fstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { Pool } from "pg";
import { openPostgresAuthorityStore } from "live-module-updates/postgres";
import type { PostgresHostSession } from "live-module-updates/postgres";
import { createConnectedSyncConnector, createSyncPreparation } from "@agent-teams/sync-foundation/live";
import { routedPowerSyncEntry } from "@agent-teams/sync-foundation/get-modular";
import { createPowerSyncCommandRoute } from "@agent-teams/sync-foundation/powersync";
import { enqueue, openClient } from "./client.ts";
import { connector, createNoteAuthoritySubmission, uploadOptions } from "./notes.ts";
import { createNotesClient } from "./notes-client.ts";
import { parseNoteCommand, recoveryRecord } from "./notes-recovery.validation.ts";
import type { RenameIntent } from "./notes-command.contracts.ts";
import { startAuthority } from "./authority.ts";
import { candidate, domainId } from "./lmu.test-support.ts";
import { startPublicationProxy } from "./publication-proxy.test-support.ts";
import type { FaultObservation } from "./publication-proxy.test-support.ts";
import { eventually } from "./replication.test-support.ts";

function requiredPath(name: string): string {
  const value = process.env[name];
  assert.ok(value !== undefined && isAbsolute(value), name + " requires an explicit absolute path");
  return value;
}

const root = requiredPath("SYNC_DURABLE_ROOT");
const output = requiredPath("SYNC_QUALIFICATION_OUTPUT");
const sourceRevision = process.env.SYNC_QUALIFICATION_SOURCE_SHA;
assert.ok(sourceRevision !== undefined && /^[0-9a-f]{40}$/u.test(sourceRevision));
const coldRefusals = {
  "refuse-missing": { epoch: "2", closedEpoch: "3", cause: /ENOENT/u, expectedLoads: ["B"] },
  "refuse-corrupt": { epoch: "4", closedEpoch: "5", cause: /Committed Sync closure manifest differs/u, expectedLoads: ["B"] },
  "refuse-incompatible": { epoch: "6", closedEpoch: "7", cause: /committed initial candidate is not compatible/u, expectedLoads: [] },
} as const;
const phase = process.argv[2];
assert.ok(phase === "publish" || phase === "reopen" || phase === "refuse-missing" ||
  phase === "refuse-corrupt" || phase === "refuse-incompatible");
const first = phase === "publish";
const lostPublication = process.env.SYNC_DURABLE_LOST_PUBLICATION === "1";
const refusal = phase === "publish" || phase === "reopen" ? undefined : coldRefusals[phase];
assert.ok(refusal === undefined || lostPublication, "Cold refusal cases use the original lost-publication domain");
const connectedCrash = process.env.SYNC_DURABLE_CONNECTED === "1";
assert.ok(!connectedCrash || !lostPublication, "Connected effect loss is a separate native campaign");
const scenarioDomain = lostPublication ? domainId + "/lost-publication" : connectedCrash ? domainId + "/connected-crash" : domainId;
const lockPath = join(root, lostPublication ? "host-lost-publication.lock" : connectedCrash ? "host-connected.lock" : "host.lock");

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
  const loaded: string[] = [];
  const prepared: string[] = [];
  const credentialReads: string[] = [];
  const deniedRequests: string[] = [];
  const connectedGate = { seeded: Promise.withResolvers<boolean>(), denialValidated: false, readmitted: false };
  const transport = connector(receiver.api, receiver.session);
  const submit = createNoteAuthoritySubmission(receiver.api, receiver.session, () => { deniedRequests.push("access-denied"); });
  const preparation = createSyncPreparation(database, async description => {
    loaded.push(description.generationId);
    assert.ok(description.generationId === "A" || description.generationId === "B");
    assert.deepEqual(description, candidate(description.generationId), "Exact admitted Sync candidate required");
    // This trusted TEST Host has two admitted entries, not a new registry.
    // B's source-bound descriptor is retained independently of the LMU head.
    if (description.generationId === "B") {
      assert.deepEqual(await readEvidence("candidate-B.json"), description, "Committed Sync closure manifest differs");
    }
    prepared.push(description.generationId);
    // LMU durable preparation has already reserved this original before loading B.
    if (description.generationId === "B") { armPublication?.(); }
    return { entry: routedPowerSyncEntry, host: {
      routes: [createPowerSyncCommandRoute(uploadOptions(async command => {
        assert.equal(description.generationId, "B");
        assert.deepEqual(command, intent);
        if (connectedCrash) {
          if (first) {
            assert.equal(await connectedGate.seeded.promise, true, "Do not submit before the original evidence is durable");
          } else if (!connectedGate.readmitted) {
            // The real native uploader has entered B. Reject its original at the
            // HTTP receiver; do not perform another upload or acknowledge FIFO.
            receiver.setSessionAccess(receiver.session, { allowed: false });
            await assert.rejects(() => submit(command));
            assert.ok(deniedRequests.includes("access-denied"));
            assert.equal(receiver.attempts.has(intent.requestId), false);
            await assertPending(database);
            assert.deepEqual(await ownerEvidence(pool), await readEvidence("owner-effect-before-kill.json"));
            assert.deepEqual(await retainedDraft(database), [newerDraft]);
            connectedGate.denialValidated = true;
            throw new Error("TEST original denied by actual receiver");
          }
          assert.equal(database.connected, true, "A real connected worker owns this upload");
        }
        const result = await submit(command);
        assert.equal(result, "committed");
        if (first && !lostPublication) {
          await assertPending(database);
          await writeEvidence("owner-effect-before-kill.json", await ownerEvidence(pool));
          if (connectedCrash) {
            assert.ok(credentialReads.length > 0 && credentialReads.every(value => value === "B"));
            assert.equal(receiver.attempts.get(intent.requestId), 1);
            await writeEvidence("connected-before-kill.json", { sourceRevision, pid: process.pid,
              connected: database.connected, generation: "B", nativeUpload: true, credentialReads });
          }
          // The receiver committed; the connector cannot persist the local receipt or ACK the FIFO.
          process.kill(process.pid, "SIGKILL");
          throw new Error("Expected process death before returning the original receipt");
        }
        return result;
      }))],
      async fetchCredentials() {
        const value = connectedCrash ? await transport.fetchCredentials() : null;
        credentialReads.push(description.generationId);
        return value;
      },
    } };
  });
  return { preparation, loaded, prepared, credentialReads, deniedRequests, connectedGate };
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
  // LMU retains its exact socket-only PG19 authority. The existing pinned
  // service profile independently owns the actual replicated Notes database.
  const pool = connectedCrash
    ? new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture" })
    : new Pool(connection);
  cleanup.unshift(() => pool.end());
  const key = process.env.PS_CLIENT_AUTH_KEY;
  assert.ok(!connectedCrash || (key !== undefined && key.length > 0), "Actual PowerSync service required");
  const receiver = await startAuthority(pool, "http://127.0.0.1:8080",
    connectedCrash && key !== undefined ? Buffer.from(key, "base64url") : randomBytes(32));
  cleanup.unshift(() => receiver.close());
  const database = await openClient(join(root, lostPublication ? "client-lost-publication.sqlite" : connectedCrash ? "client-connected.sqlite" : "client.sqlite"));
  cleanup.unshift(async () => { await database.close(); });
  const sessionOptions = { domainId: scenarioDomain, incarnation: "d19-durable-1", initial: candidate("A"),
    history: { maxAttempts: 4, maxBytes: 65536 }, lock: inheritedLock() };
  const session = first ? await store.create(sessionOptions) : await store.openExisting(sessionOptions);
  cleanup.unshift(async () => {
    assert.equal((await session.close()).complete, true);
    if (refusal !== undefined) { assert.equal(session.inspect().ownerEpoch, refusal.closedEpoch); }
  });
  const notes = createNotesClient(database, receiver.readAccess(receiver.session).access);
  cleanup.unshift(() => notes.close());
  const { preparation, loaded, prepared, credentialReads, deniedRequests, connectedGate } = prepareOwner(database, pool, receiver,
    proxy === undefined || fault === undefined ? undefined : () => {
      void proxy.arm().then(fault.resolve, fault.reject);
    });
  const attach = () => session.attach({ preparation,
    compatibility: { check: ({ candidate: proposed }) => proposed.contract.id === domainId &&
      proposed.contract.revision === (phase === "refuse-incompatible" ? "2" : "1")
      ? { status: "compatible" } : { status: "refused", reason: "incompatible" } },
    limits: { maxAttempts: 4, maxCandidates: 2, maxRetainedPredecessors: 2, maxActiveWork: 8 },
  });
  if (refusal !== undefined) {
    const evidence = await verifyColdRefusal({ pool, receiver, database, session, attach,
      loaded, prepared, credentialReads, deniedRequests }, refusal);
    return { kind: "refused" as const, evidence };
  }
  const attached = await attach();
  assert.equal(attached.status, "attached");
  if (connectedCrash) { cleanup.unshift(() => database.disconnect()); }
  return { kind: "attached" as const, pool, receiver, database, notes, session,
    runtime: attached.runtime, prepared, credentialReads, deniedRequests, fault, connectedGate };
}

type Owner = Extract<Awaited<ReturnType<typeof openOwner>>, { kind: "attached" }>;

type ColdRefusal = (typeof coldRefusals)[keyof typeof coldRefusals];
interface ColdRefusalOwner {
  readonly pool: Pool;
  readonly receiver: Awaited<ReturnType<typeof startAuthority>>;
  readonly database: Awaited<ReturnType<typeof openClient>>;
  readonly session: PostgresHostSession;
  readonly attach: () => Promise<unknown>;
  readonly loaded: readonly string[];
  readonly prepared: readonly string[];
  readonly credentialReads: readonly string[];
  readonly deniedRequests: readonly string[];
}

/** A fresh process must not substitute A or a new original for unavailable B. */
async function verifyColdRefusal(owner: ColdRefusalOwner, expected: ColdRefusal) {
  const before = owner.session.inspect();
  assert.equal(before.ownerEpoch, expected.epoch);
  assert.equal(before.serving, false);
  assert.equal(before.head.generationId, "B");
  assert.deepEqual(before.candidate, candidate("B"));
  assert.equal(before.history.attempts, 1);
  assert.deepEqual(await owner.session.original("to-B"), await readEvidence("original-publication.json"));
  await assertPending(owner.database);
  await assertUnsent(owner.pool);
  await assert.rejects(owner.attach, (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message, "Committed generation reconstruction or attachment failed");
    assert.ok(error.cause instanceof Error);
    assert.match(error.cause.message, expected.cause);
    return true;
  });
  const after = owner.session.inspect();
  assert.equal(after.ownerEpoch, expected.epoch);
  assert.equal(after.serving, false);
  assert.equal(after.sealed, true);
  assert.deepEqual(after.head, before.head);
  assert.deepEqual(after.candidate, before.candidate);
  assert.deepEqual(after.history, before.history);
  assert.deepEqual(owner.loaded, expected.expectedLoads);
  assert.deepEqual(owner.prepared, []);
  assert.deepEqual(owner.credentialReads, []);
  assert.deepEqual(owner.deniedRequests, []);
  assert.equal(owner.receiver.attempts.size, 0);
  await assertPending(owner.database);
  await assertUnsent(owner.pool);
  assert.deepEqual(await retainedDraft(owner.database), [newerDraft]);
  assert.deepEqual(await retainedDraft(owner.database), await readEvidence("retained-draft.json"));
  return { sourceRevision, pid: process.pid, phase, head: after.head, ownerEpoch: after.ownerEpoch,
    closedEpoch: expected.closedEpoch, loaded: owner.loaded, refusedBeforeServing: true,
    noFallbackOrNewAttempt: true, originalFifoPreserved: true, noOwnerEffect: true, newerDraftPreserved: true };
}

const newerDraft = { title: "newer unsent edit", revision: 2, base_revision: 1, format_version: 2 };
async function retainedDraft(database: Awaited<ReturnType<typeof openClient>>) {
  return database.getAll("SELECT title, revision, base_revision, format_version FROM note_drafts WHERE id = ?", [intent.noteId]);
}

async function seedOriginal(owner: Owner) {
  const { pool, database, notes } = owner;
  await pool.query("INSERT INTO notes (id,owner_id,title,revision) VALUES ($1,$2,$3,1)",
    [intent.noteId, "fixture-owner", "before edit"]);
  await writeEvidence("original-command.json", intent);
  if (connectedCrash) {
    await eventually(async () => (await database.getAll("SELECT id FROM notes WHERE id = ? AND revision = 1",
      [intent.noteId])).length === 1, "actual replicated original before native queue admission");
  }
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

/** No control operations are admitted during this fixed committed-B crash
 * campaign. The binding is the original durable publication receipt, not a
 * second authority or a diagnostic snapshot. LMU still admits each call. */
async function connectCommittedB(owner: Owner) {
  const original = await owner.session.original("to-B");
  assert.ok(original.status === "known" && original.receipt?.status === "committed");
  const generation = original.receipt.head.generationId;
  assert.equal(generation, "B");
  const stable = createConnectedSyncConnector(owner.database, owner.runtime, () => generation);
  await owner.database.connect(stable);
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
  if (connectedCrash) {
    await connectCommittedB(owner);
    await eventually(() => Promise.resolve(owner.database.connected), "actual PowerSync worker connected before original admission");
    try {
      await seedOriginal(owner);
      owner.connectedGate.seeded.resolve(true);
    } catch (error) {
      owner.connectedGate.seeded.resolve(false);
      throw error;
    }
    // No explicit upload invocation. The native worker must consume the
    // original and terminate this actual process at the commit/receipt cut.
    await new Promise<never>((_resolve, reject) => {
      setTimeout(() => {
        reject(new Error("Native connected worker did not reach process-loss barrier"));
      }, 90_000);
    });
  } else {
    await seedOriginal(owner);
    await runtime.invoke("upload");
  }
  throw new Error("Expected SIGKILL during the original upload");
}

async function recover(owner: Owner) {
  const { pool, receiver, database, session, runtime, prepared, credentialReads, deniedRequests } = owner;
  const before = recoveryRecord(await readEvidence("owner-before-kill.json"));
  assert.ok(typeof before.pid === "number");
  assert.notEqual(before.pid, process.pid);
  // Each failed cold attach is closed and fenced before the next real acquisition.
  // The effect-loss case still proves 1→2→3 without those intervening owners.
  assert.equal(session.inspect().ownerEpoch, lostPublication ? "8" : "2");
  const state = await session.reconcile();
  assert.equal(state.ownerEpoch, lostPublication ? "9" : "3");
  assert.equal(state.head.generationId, "B");
  assert.equal(state.history.attempts, 1);
  assert.deepEqual(prepared, ["B"]);
  assert.deepEqual(await session.original("to-B"), await readEvidence("original-publication.json"));
  assert.deepEqual(await session.original("never-admitted"), { status: "unknown" });
  if (!connectedCrash) {
    assert.deepEqual(await runtime.invoke("fetch-credentials"),
      { status: "returned", generationId: "B", value: { kind: "credentials", credentials: null } });
    assert.deepEqual(credentialReads, ["B"]);
  } else { assert.deepEqual(credentialReads, []); }
  await assertPending(database);
  const committed = lostPublication ? undefined : await readEvidence("owner-effect-before-kill.json");
  if (lostPublication) { await assertUnsent(pool); }
  else { assert.deepEqual(await ownerEvidence(pool), committed); }
  assert.deepEqual(await retainedDraft(database), [newerDraft]);
  assert.deepEqual(await retainedDraft(database), await readEvidence("retained-draft.json"));
  if (connectedCrash) { await recoverConnected(owner, before.pid); }
  else {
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
  }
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
    revokedReceiverRefusedBeforeEffect: true, newerDraftPreserved: true, unknownPublicationOriginalNotFabricated: true,
    actualConnectedWorkerCrashRecovery: connectedCrash, nativeRetryWithoutExplicitUpload: connectedCrash };
}

/** Reopen the same physical SQLite FIFO with a fresh LMU owner and actual
 * service connection. Only the native worker may retry the original. */
async function recoverConnected(owner: Owner, previousPid: number) {
  const { database, receiver, connectedGate, credentialReads } = owner;
  const prior = recoveryRecord(await readEvidence("connected-before-kill.json"));
  assert.equal(prior.pid, previousPid);
  assert.equal(prior.sourceRevision, sourceRevision);
  assert.equal(prior.connected, true);
  assert.equal(prior.nativeUpload, true);
  assert.equal(prior.generation, "B");
  await connectCommittedB(owner);
  await eventually(() => Promise.resolve(connectedGate.denialValidated), "native worker's original rejected by real receiver");
  assert.equal(receiver.attempts.has(intent.requestId), false);
  await assertPending(database);
  // The business receiver's owner explicitly restores access; no upload call
  // or replay loop is issued by the test. Observe the native queue settle.
  connectedGate.readmitted = true;
  receiver.setSessionAccess(receiver.session, { allowed: true });
  await eventually(async () => (await database.getNextCrudTransaction()) === null, "native retry of the original after re-admission");
  await eventually(async () => (await database.getAll("SELECT id FROM notes WHERE id = ? AND revision = 2 AND title = ?",
    [intent.noteId, intent.title])).length === 1, "actual replica converged with the original owner effect");
  assert.equal(database.connected, true);
  assert.ok(credentialReads.length > 0 && credentialReads.every(value => value === "B"));
}

// Process lifetime is the discriminator, not a simulation with an in-memory authority.
const cleanup: (() => Promise<void>)[] = [];
const failures: unknown[] = [];
let result: { readonly name: string; readonly evidence: unknown } | undefined;
try {
  if (first) { await writeEvidence("candidate-B.json", candidate("B")); }
  const owner = await openOwner(cleanup);
  if (owner.kind === "refused") { result = { name: phase + ".json", evidence: owner.evidence }; }
  else if (first) {
    if (lostPublication) { await publishWithoutAcknowledgement(owner); }
    else { await publish(owner); }
  }
  else { result = { name: "reconstructed-owner.json", evidence: await recover(owner) }; }
} catch (error) { failures.push(error); }
for (const close of cleanup) {
  try { await close(); } catch (error) { failures.push(error); }
}
if (failures.length !== 0) { throw new AggregateError(failures, "Durable Sync owner qualification failed"); }
assert.ok(result !== undefined);
// Evidence exists only after every admitted owner, including a failed bootstrap, closes.
await writeEvidence(result.name, result.evidence);
