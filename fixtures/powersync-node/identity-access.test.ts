import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-node";
import { IdentityService } from "@agent-teams/identity-contracts";
import type { ConsumerEvidencePolicy } from "@agent-teams/identity-contracts";
import { Pool } from "pg";
import { decodeJwt } from "jose";
import { startIdentityRuntime } from "./identity-native.test-support.ts";
import { createIdentityNotesAccess } from "./identity-notes-access.ts";
import type { IdentityNotesAccess } from "./identity-notes-access.ts";
import { startAuthority } from "./authority.ts";
import { openClient } from "./client.ts";
import { connector, createNoteAuthoritySubmission } from "./notes.ts";
import { createNotesClient } from "./notes-client.ts";
import { eventually, flowEvidence } from "./replication.test-support.ts";
import type { CommonPowerSyncDatabase } from "@powersync/common";

const clockInstanceId = randomUUID();
const policy: ConsumerEvidencePolicy = {
  clockInstanceId, consumerId: "second-product", policyId: "second-product-ordinary-login",
  maximumStatusAgeMs: 60_000, clockUncertaintyMs: 0,
};

async function login(runtime: Awaited<ReturnType<typeof startIdentityRuntime>>) {
  const { human, workload } = await runtime.credentials();
  const client = createClient(IdentityService, createConnectTransport({ baseUrl: runtime.url, httpVersion: "1.1" }));
  const origin = { clockInstanceId, firstAttemptStartedMonotonicMs: performance.now() };
  const response = await client.resolveSelf({ idempotencyKey: randomUUID() },
    { headers: { authorization: "Bearer " + human }, timeoutMs: 10_000 });
  const receivedMonotonicMs = performance.now();
  return createIdentityNotesAccess({ response, policy, origin, receivedMonotonicMs,
    async observe(pin) {
      const result = await client.getAccountStatus({
        account: { accountId: pin.accountId, authorityIncarnation: pin.authorityIncarnation },
      }, { headers: { authorization: "Bearer " + workload }, timeoutMs: 10_000 });
      if (result.status === undefined) { throw new Error("Identity status absent"); }
      return result.status;
    },
  });
}

async function queueBytes(db: CommonPowerSyncDatabase) {
  const head = await db.getNextCrudTransaction();
  return head?.crud.map((entry) => entry.toJSON()) ?? [];
}

function bindOwner(pool: Pool, key: Uint8Array, access: IdentityNotesAccess) {
  // This disposable composition explicitly assigns exactly the authenticated
  // account to the synthetic Notes owner. No email matching or arbitrary
  // actor from a request body. The other demo actor is denied in this profile.
  return startAuthority(pool, "http://127.0.0.1:8080", key, {
    accessGate: { actorId: "fixture-owner", access: access.access },
  });
}

async function observeNote(db: CommonPowerSyncDatabase, noteId: string, revision: number) {
  await eventually(async () => (await db.getAll("SELECT id FROM notes WHERE id = ? AND revision = ?", [noteId, revision])).length === 1,
    "actual Notes projection at requested revision");
}

await test("actual Identity lease gates installed SDK custody and server admission", { timeout: 300_000 }, async (t) => {
  const runtime = await startIdentityRuntime(t);
  const root = await mkdtemp(join(tmpdir(), "sync-identity-consumer-"));
  const filename = join(root, "client.sqlite");
  t.after(() => rm(root, { recursive: true, force: true }));
  const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture" });
  t.after(() => pool.end());
  const rawKey = process.env.PS_CLIENT_AUTH_KEY;
  assert.ok(rawKey !== undefined);
  const key = Buffer.from(rawKey, "base64url");
  const noteId = randomUUID();
  await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'Identity base', 1)", [noteId]);
  const initial = await login(runtime);
  const initialPin = initial.pin();
  const firstOwner = await bindOwner(pool, key, initial);
  let database = await openClient(filename);
  let notes = createNotesClient(database, firstOwner.readAccess(firstOwner.session).access);
  let firstClosed = false;
  let fresh: IdentityNotesAccess | undefined;
  let owner: Awaited<ReturnType<typeof bindOwner>> | undefined;
  try {
    assert.equal(initial.access.current().kind, "allowed");
    const credentials = await connector(firstOwner.api, firstOwner.session).fetchCredentials();
    assert.ok(credentials !== null);
    const expiration = decodeJwt(credentials.token).exp;
    const allowed = firstOwner.readAccess(firstOwner.session).access.current();
    assert.equal(allowed.kind, "allowed");
    assert.ok(expiration !== undefined && expiration * 1_000 <= allowed.expiresAt,
      "actual signed replication token must not outlive the admitted Identity lease");
    assert.equal((await fetch(firstOwner.api + "/credentials", { headers: { authorization: "Bearer " + firstOwner.otherSession } })).status, 403);
    await database.connect(connector(firstOwner.api, firstOwner.session));
    await observeNote(database, noteId, 1);
    await database.disconnect();
    assert.deepEqual(await notes.saveDraft({ noteId, title: "original offline edit", expectedDraftRevision: 0 }), { kind: "saved", revision: 1 });
    const original = await notes.submitDraft({ noteId, draftRevision: 1 });
    assert.equal(original.kind, "admitted");
    assert.deepEqual(await notes.saveDraft({ noteId, title: "newer retained draft", expectedDraftRevision: 1 }), { kind: "saved", revision: 2 });
    const bytes = await queueBytes(database);
    assert.equal(bytes.length, 1);
    assert.equal(await initial.refresh(), true);
    assert.equal(initial.pin().proofDeadlineMonotonicMs, initialPin.proofDeadlineMonotonicMs);
    const lease = initial.pin();
    const expiry = Math.min(lease.proofDeadlineMonotonicMs, lease.statusDeadlineMonotonicMs);
    const expired = Promise.withResolvers<void>();
    const unsubscribe = initial.access.subscribe(() => {
      if (initial.access.current().kind === "denied") { expired.resolve(); }
    });
    try {
      await delay(Math.max(0, Math.ceil(expiry - performance.now()) + 50));
      assert.equal(initial.access.current().kind, "denied");
      await expired.promise;
    } finally { unsubscribe(); }
    assert.equal(await initial.refresh(), false, "stale session cannot silently renew");
    assert.deepEqual(await notes.read(noteId), { kind: "unavailable", reason: { code: "notes.access-expired" } });
    assert.deepEqual(await notes.saveDraft({ noteId, title: "denied edit", expectedDraftRevision: 2 }),
      { kind: "refused", reason: { code: "notes.access-expired" } });
    await assert.rejects(connector(firstOwner.api, firstOwner.session).fetchCredentials());
    assert.deepEqual(await queueBytes(database), bytes);
    assert.equal(firstOwner.attempts.size, 0);

    await notes.close();
    await database.close();
    await firstOwner.close();
    initial.close();
    firstClosed = true;
    // New actual provider login and ResolveSelf, not a replacement timestamp
    // for the prior idempotency receipt.
    fresh = await login(runtime);
    assert.equal(fresh.pin().accountId, initialPin.accountId);
    assert.equal(fresh.pin().authorityIncarnation, initialPin.authorityIncarnation);
    owner = await bindOwner(pool, key, fresh);
    database = await openClient(filename);
    notes = createNotesClient(database, owner.readAccess(owner.session).access);
    assert.deepEqual(await queueBytes(database), bytes);
    await database.connect(connector(owner.api, owner.session));
    await observeNote(database, noteId, 2);
    await eventually(async () => await database.getNextCrudTransaction() === null, "same original settled");
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows,
      [{ title: "original offline edit", revision: 2 }]);
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = $1", [original.requestId])).rowCount, 1);
    const retained = await notes.read(noteId);
    assert.equal(retained.kind, "available");
    assert.equal(retained.value.draft?.title, "newer retained draft");
    await database.disconnect();
    // Stage a distinct original for the real server-side revocation witness.
    assert.deepEqual(await notes.saveDraft({ noteId, title: "revoked original", expectedDraftRevision: 2 }), { kind: "saved", revision: 3 });
    const revoked = await notes.submitDraft({ noteId, draftRevision: 3 });
    assert.equal(revoked.kind, "admitted");
    const pending = await queueBytes(database);
    const staged = await notes.read(noteId);
    assert.equal(staged.kind, "available");
    assert.ok(staged.value.submission !== null);
    const expectedRevision = staged.value.submission.expectedRevision;
    const pin = fresh.pin();
    await runtime.suspend({ accountId: pin.accountId, authorityIncarnation: pin.authorityIncarnation }, pin.lastRevision);
    assert.equal(await fresh.refresh(), false);
    assert.equal(fresh.access.current().kind, "denied");
    await assert.rejects(connector(owner.api, owner.session).fetchCredentials());
    assert.deepEqual(await notes.read(noteId), { kind: "unavailable", reason: { code: "notes.access-expired" } });
    await assert.rejects(createNoteAuthoritySubmission(owner.api, owner.session)({
      requestId: revoked.requestId, noteId, expectedRevision, title: "revoked original",
    }));
    assert.deepEqual(await queueBytes(database), pending);
    assert.equal(owner.attempts.has(revoked.requestId), false, "actual receiver refused before mutation");
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = $1", [revoked.requestId])).rowCount, 0);
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows,
      [{ title: "original offline edit", revision: 2 }]);
    await flowEvidence(t, "identity-bound-sync-consumer", {
      actualKeycloak: true, actualIdentityConnect: true, actualPostgreSQL: true, actualNativeSQLite: true,
      workloadDidNotExtendProof: true, naturalLeaseExpiry: true, explicitFreshLogin: true,
      sameOriginalAfterReopen: true, ownerEffects: 1, ownerReceipts: 1,
      revokedActorRefusedBeforeEffect: true, revokedOriginalRetained: true,
      otherActorRefused: true, replicationTokenBoundToLease: true, revokedCredentialsRefused: true, productionConsumer: false,
    });
  } finally {
    await notes.close();
    if (!database.closed) { await database.close(); }
    if (owner !== undefined) { await owner.close(); }
    fresh?.close();
    if (!firstClosed) { await firstOwner.close(); initial.close(); }
  }
});
