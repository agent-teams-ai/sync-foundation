import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eventually } from "./replication.test-support.ts";
import { test } from "node:test";
import { Pool } from "pg";
import { connector, enqueue, openClient } from "./client.ts";
import { startAuthority } from "./authority.ts";
import { createConnectedSyncConnector, createSyncPreparation } from "@agent-teams/sync-foundation/live";
import type { SyncOperation, SyncOperationResult } from "@agent-teams/sync-foundation/live";
import { routedPowerSyncEntry } from "@agent-teams/sync-foundation/get-modular";
import { createPowerSyncCommandRoute } from "@agent-teams/sync-foundation/powersync";
import { createUpdateRuntime } from "live-module-updates";
import type { UpdateRuntime, UpdateHandle } from "live-module-updates";
import { candidate, createAuthority, domainId } from "./lmu.test-support.ts";
import { serviceFixture, observeRevision } from "./reference-flows.test-support.ts";
import { createNoteAuthoritySubmission, uploadOptions } from "./notes.ts";
import { flowEvidence } from "./replication.test-support.ts";

await test("offline device reopens, retries lost commit acknowledgement and converges with second replica", { timeout: 300_000 }, async () => {
  const key = process.env.PS_CLIENT_AUTH_KEY;
  assert.ok(key !== undefined && key.length > 0, "Run the isolated service fixture");
  const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture" });
  const root = await mkdtemp(join(tmpdir(), "sync-service-"));
  const authority = await startAuthority(pool, "http://127.0.0.1:8080", Buffer.from(key, "base64url"));
  authority.loseNextAcknowledgement();
  let a = await openClient(join(root, "a.db"));
  const b = await openClient(join(root, "b.db"));
  const noteId = randomUUID();
  const intent = { requestId: randomUUID(), noteId, expectedRevision: 1, title: "offline edit" };
  const transport = connector(authority.api, authority.session);
  try {
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, $2, $3, 1)", [noteId, "fixture-owner", "original"]);
    for (const expectedRevision of [0, -1]) {
      const malformed = { ...intent, requestId: randomUUID(), expectedRevision };
      const rejected = await fetch(new URL("/rename", authority.api), {
        method: "POST",
        headers: { Authorization: `Bearer ${authority.session}`, "Content-Type": "application/json" },
        body: JSON.stringify(malformed),
      });
      assert.equal(rejected.ok, false, "invalid revision must be rejected before authority mutation");
      assert.equal(authority.attempts.has(malformed.requestId), false, "invalid shape never reaches rename");
      assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = $1", [malformed.requestId])).rowCount, 0);
      assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows, [{ title: "original", revision: 1 }]);
    }
    await b.connect(transport);
    await eventually(async () => (await b.getAll("SELECT id FROM notes WHERE id = ?", [noteId])).length === 1, "initial replica");
    await enqueue(a, intent); // A has not connected to any service.
    await a.close();
    a = await openClient(join(root, "a.db"));
    assert.ok(await a.getNextCrudTransaction(), "the real SQLite queue survives reopen");
    await a.connect(transport);
    await eventually(async () => (await a.getAll("SELECT status FROM receipts WHERE id = ? AND status = 'committed'", [intent.requestId])).length === 1, "durable accepted receipt");
    assert.ok((authority.attempts.get(intent.requestId) ?? 0) >= 2, "lost acknowledgement was retried");
    await eventually(async () => (await a.getNextCrudTransaction()) === null, "queue acknowledgement");
    for (const device of [a, b]) {
      await eventually(async () => (await device.getAll("SELECT id FROM notes WHERE id = ? AND revision = 2 AND title = ?", [noteId, intent.title])).length === 1, "replica convergence");
    }
    const row = (await pool.query<{ revision: number }>("SELECT revision FROM notes WHERE id = $1", [noteId])).rows[0];
    assert.equal(row?.revision, 2, "same request did not apply twice");
    const reused = await fetch(new URL("/rename", authority.api), {
      method: "POST",
      headers: { Authorization: `Bearer ${authority.session}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...intent, title: "different payload under an old request" }),
    });
    assert.equal(reused.status, 409, "same request identity cannot authorize different bytes");
    const stale = { ...intent, requestId: randomUUID(), title: "stale edit" };
    const followingNoteId = randomUUID();
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'independent original', 1)", [followingNoteId]);
    const following = { ...intent, requestId: randomUUID(), noteId: followingNoteId, title: "after terminal conflict" };
    await enqueue(b, stale);
    await enqueue(b, following);
    await eventually(async () => (await b.getAll("SELECT status FROM receipts WHERE id = ? AND status = 'conflict'", [stale.requestId])).length === 1, "stale revision conflict");
    await eventually(async () => (await b.getAll("SELECT status FROM receipts WHERE id = ? AND status = 'committed'", [following.requestId])).length === 1, "independent command after terminal conflict");
    await eventually(async () => (await b.getNextCrudTransaction()) === null, "terminal conflict and following command acknowledgement");
    assert.deepEqual(await b.getAll("SELECT conflict_title FROM receipts WHERE id = ?", [stale.requestId]), [{ conflict_title: stale.title }]);
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows, [{ title: intent.title, revision: 2 }]);
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [followingNoteId])).rows, [{ title: following.title, revision: 2 }]);
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE actor = $1 AND request_id = ANY($2::uuid[])", ["fixture-owner", [intent.requestId, stale.requestId, following.requestId]])).rowCount, 3);

    const revokedId = randomUUID();
    const deletedId = randomUUID();
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'revoked original', 1), ($2, 'fixture-owner', 'deleted original', 1)", [revokedId, deletedId]);
    await eventually(async () => (await a.getAll("SELECT id FROM notes WHERE id IN (?, ?)", [revokedId, deletedId])).length === 2, "offline access snapshot");
    await a.disconnect();
    const revoked = { requestId: randomUUID(), noteId: revokedId, expectedRevision: 1, title: "stale revoked write" };
    const deleted = { requestId: randomUUID(), noteId: deletedId, expectedRevision: 1, title: "stale deleted write" };
    await enqueue(a, revoked);
    await enqueue(a, deleted);
    // Ownership is the fixture's access grant. Change it at the receiver while
    // the old owner is offline; the old local projection grants no authority.
    await pool.query("UPDATE notes SET owner_id = 'fixture-other' WHERE id = $1", [revokedId]);
    await pool.query("DELETE FROM notes WHERE id = $1", [deletedId]);
    await a.connect(transport);
    for (const denied of [revoked, deleted]) {
      await eventually(async () => (await a.getAll("SELECT id FROM receipts WHERE id = ? AND status = 'denied'", [denied.requestId])).length === 1, "revoked/deleted command denied");
    }
    await eventually(async () => (await a.getNextCrudTransaction()) === null, "denied commands settled");
    for (const device of [a, b]) {
      await eventually(async () => (await device.getAll("SELECT id FROM notes WHERE id IN (?, ?)", [revokedId, deletedId])).length === 0, "revoked and deleted projections removed");
    }
    assert.deepEqual((await pool.query("SELECT owner_id, title, revision FROM notes WHERE id = $1", [revokedId])).rows, [{ owner_id: "fixture-other", title: "revoked original", revision: 1 }]);
    assert.equal((await pool.query("SELECT id FROM notes WHERE id = $1", [deletedId])).rowCount, 0, "stale queue cannot resurrect deleted data");
  } finally {
    await Promise.all([a.close(), b.close()]);
    await authority.close();
    await pool.end();
    await rm(root, { recursive: true, force: true });
  }
});


await test("connected native PowerSync uploads through a stable LMU connector without a second retry owner", { timeout: 300_000 }, async (t) => {
  const { pool, authority: receiver, device } = await serviceFixture(t);
  const active = await device("live-connected");
  const foreign = await device("foreign-database");
  const database = active.database;
  const { authority } = createAuthority();
  const resume = Promise.withResolvers<void>();
  const resumeCredential = Promise.withResolvers<void>();
  const calls: string[] = [];
  const credentials: string[] = [];
  const released: string[] = [];
  const aSession = receiver.session;
  let bSession: string | undefined;
  let aHeld = false;
  let holdNextACredential = false;
  let aCredentialHeld = false;
  let staleCredentialCheck: Promise<void> | undefined;
  let failedBReceipt = false;
  let runtime: UpdateRuntime<readonly [SyncOperation], SyncOperationResult> | undefined;
  let update: UpdateHandle | undefined;
  const first = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "A committed" };
  const second = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "B committed" };
  const stale = { requestId: randomUUID(), noteId: randomUUID(), expectedRevision: 1, title: "stale effect" };
  const preparation = createSyncPreparation(database, async (description, resources) => {
    const generation = description.generationId;
    assert.equal(description.closureId, candidate(generation).closureId);
    assert.ok(generation === "A" || generation === "B");
    const session = generation === "A" ? aSession : bSession;
    assert.ok(session);
    const transport = connector(receiver.api, session);
    const submit = createNoteAuthoritySubmission(receiver.api, session);
    await resources.setup({
      name: "connected-receiver",
      setup: () => session,
      cleanup() { released.push(generation); },
    });
    return {
      entry: routedPowerSyncEntry,
      host: {
        routes: [createPowerSyncCommandRoute(uploadOptions(async (intent) => {
          calls.push(generation + ":" + intent.requestId);
          // The actual receiver checks its current session before effect. An
          // LMU invocation lease alone cannot authorize a business mutation.
          const receipt = await submit(intent);
          if (generation === "A" && intent.requestId === first.requestId) {
            aHeld = true;
            await resume.promise;
          }
          if (generation === "B" && intent.requestId === second.requestId && !failedBReceipt) {
            failedBReceipt = true;
            throw new Error("TEST lost B receipt after receiver commit");
          }
          return receipt;
        }))],
        async fetchCredentials() {
          const hold = generation === "A" && holdNextACredential;
          if (hold) { holdNextACredential = false; }
          const value = await transport.fetchCredentials();
          credentials.push(generation);
          if (hold) {
            assert.ok(value);
            aCredentialHeld = true;
            await resumeCredential.promise;
          }
          return value;
        },
      },
    };
  });
  try {
    for (const intent of [first, second, stale]) {
      await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'before', 1)", [intent.noteId]);
    }
    const initial = preparation.open({
      domainId, request: { attemptId: "initial-connected", candidate: candidate("A") }, baseline: authority.read(),
    });
    try {
      const prepared = await initial.prepare();
      runtime = createUpdateRuntime({
        domainId, authority, preparation,
        initial: { candidate: candidate("A"), invoke: prepared.invoke, release: initial.close },
        compatibility: { check: ({ candidate: proposed }) => proposed.contract.id === domainId && proposed.contract.revision === "1"
          ? { status: "compatible" } : { status: "refused", reason: "schema-incompatible" } },
        limits: { maxAttempts: 4, maxCandidates: 2, maxRetainedPredecessors: 2, maxActiveWork: 8 },
      });
    } catch (error) { await initial.close(); throw error; }
    const stable = createConnectedSyncConnector(database, runtime, () => authority.read().head.generationId);
    await assert.rejects(() => stable.uploadData(foreign.database), /database mismatch/u);
    assert.equal(calls.length, 0);
    // The actual SDK, not the test, calls uploadData for both original commands.
    await database.connect(stable);
    await observeRevision(active, first.noteId, 1, "before");
    await observeRevision(active, second.noteId, 1, "before");
    assert.equal(database.connected, true);
    assert.ok(credentials.includes("A"));
    const incompatible = runtime.startUpdate({ attemptId: "connected-incompatible", candidate: candidate("C", "2") });
    assert.equal(incompatible.status, "started");
    assert.equal((await incompatible.handle.completion).planning.status, "refused");
    await enqueue(database, first);
    await eventually(() => Promise.resolve(aHeld), "native worker A committed and held its receipt");
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [first.noteId])).rows,
      [{ title: first.title, revision: 2 }]);
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = $1", [first.requestId])).rowCount, 1);
    assert.equal((await database.getNextCrudTransaction())?.crud[0]?.id, first.requestId);
    assert.equal(database.connected, true);
    // Hold an actual A credential response obtained while A was current.
    holdNextACredential = true;
    staleCredentialCheck = assert.rejects(() => stable.fetchCredentials(), /credential generation changed/u);
    await eventually(() => Promise.resolve(aCredentialHeld), "A credential response retained across publication");
    // Rotate the existing owner session, not the account or Target. The old
    // receiver session can no longer acquire credentials or admit a new effect.
    bSession = receiver.rotateSession("owner");
    const successor = runtime.startUpdate({ attemptId: "connected-B", candidate: candidate("B") });
    assert.equal(successor.status, "started");
    update = successor.handle;
    assert.equal((await update.firstPublication).status, "unknown");
    assert.equal((await update.reconcile()).publication.status, "committed");
    resumeCredential.resolve();
    await staleCredentialCheck;
    assert.ok(await stable.fetchCredentials(), "same connected callback selects B's actual credentials");
    assert.ok(credentials.includes("B"));
    await assert.rejects(() => connector(receiver.api, aSession).fetchCredentials());
    await assert.rejects(() => createNoteAuthoritySubmission(receiver.api, aSession)(stale));
    assert.equal(receiver.attempts.has(stale.requestId), false);
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [stale.noteId])).rows,
      [{ title: "before", revision: 1 }]);
    await assert.rejects(() => stable.uploadData(database), /uploader busy/u);
    assert.deepEqual(calls, ["A:" + first.requestId]);
    assert.equal(released.length, 0);
    assert.equal((await database.getNextCrudTransaction())?.crud[0]?.id, first.requestId);
    assert.equal(database.connected, true);
    await enqueue(database, second);
    resume.resolve();
    assert.equal((await update.completion).publication.status, "committed");
    assert.deepEqual(released, ["A"]);
    await eventually(async () => (await database.getNextCrudTransaction()) === null, "native retry drains B's original FIFO");
    assert.equal(failedBReceipt, true);
    assert.ok((receiver.attempts.get(second.requestId) ?? 0) >= 2, "the upstream worker retried B's lost receipt");
    assert.equal(receiver.attempts.get(first.requestId), 1);
    assert.equal(calls[0], "A:" + first.requestId);
    assert.ok(calls.slice(1).every(value => value === "B:" + second.requestId));
    for (const intent of [first, second]) {
      assert.deepEqual(await database.getAll("SELECT status FROM receipts WHERE id = ?", [intent.requestId]), [{ status: "committed" }]);
      assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = $1", [intent.requestId])).rowCount, 1);
      assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [intent.noteId])).rows,
        [{ title: intent.title, revision: 2 }]);
    }
    assert.equal(database.connected, true);
    await database.disconnect();
    assert.equal((await runtime.close()).complete, true);
    assert.deepEqual(released, ["A", "B"]);
    await assert.rejects(() => stable.uploadData(database), /did not return/u);
    await flowEvidence(t, "connected-native-live-sync", {
      actualPostgreSQL: true, actualPowerSync: true, actualNativeSQLite: true,
      oneStableConnector: true, hostDidNotReconnect: true, heldASettledAfterPublication: true,
      staleSessionRefusedBeforeEffect: true, lateACredentialRefused: true, busyRefusedWithoutAck: true,
      nativeRetryAfterLostBReceipt: true, originalOwnerEffects: 2, originalReceipts: 2,
      scope: "Node/native cooperative operation TEST Host; not browser shared-worker or durable LMU recovery",
    });
  } finally {
    resume.resolve();
    resumeCredential.resolve();
    try { await staleCredentialCheck; }
    finally { try { if (database.connected) { await database.disconnect(); } }
    finally { try { await update?.reconcile(); } finally { await runtime?.close(); } } }
  }
});
