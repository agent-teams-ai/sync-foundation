import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { CommonPowerSyncDatabase } from "@powersync/common";
import type { Pool } from "pg";
import { startAuthority } from "./authority.ts";
import type { NotesAuthorityTestHandle } from "./authority.composition-contracts.ts";
import { openClient } from "./client.ts";
import { connector } from "./notes.ts";
import { createNotesClient } from "./notes-client.ts";
import type { DraftAdmission, NoteRead, NotesAccess } from "./notes-client.contracts.ts";
import { prepareNotesRecovery } from "./notes-recovery.ts";
import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";
import { createNotesAuthorityRecovery } from "./notes-recovery.transport.ts";
import { decodeNotesCommand } from "./notes-recovery.validation.ts";
import { createFreshNotesTestStore } from "./notes-recovery.test-support.ts";
import type { NotesRecoveryBinding, NotesRecoveryClock, NotesRecoveryStoreOrigin, PreparedNotesRecovery } from "./notes-recovery.composition-contracts.ts";
import type { NoteRecoverySelection, RecordedNoteRename } from "./notes-recovery.contracts.ts";
import { createPgRestoreFixture } from "./pg-restore.test-support.ts";
import { qualifyRestoredProjection } from "./restored-projection.test-support.ts";

const policy = { maximumCommandValidityMs: 10, fullResultGraceMs: 10, maximumClockSkewMs: 2, recoveryGraceMs: 10 };

function controlledClock(initial: number) {
  let value = initial;
  const scheduled = new Set<{ readonly deadline: number; readonly changed: () => void }>();
  const clock: NotesRecoveryClock = {
    now: () => value,
    scheduleAt(deadline, changed) {
      const entry = { deadline, changed };
      scheduled.add(entry);
      return () => { scheduled.delete(entry); };
    },
  };
  return {
    clock,
    set(next: number) {
      assert.ok(Number.isSafeInteger(next) && next >= 0);
      value = next;
      const snapshot = Array.from(scheduled);
      for (const entry of snapshot) {
        if (entry.deadline <= value) { scheduled.delete(entry); entry.changed(); }
      }
    },
  };
}

function cachedAccess(clock: NotesRecoveryClock) {
  let revoked = false;
  const listeners = new Set<() => void>();
  const access: NotesAccess = {
    current: () => !revoked && clock.now() < 10_000 ? { kind: "allowed", expiresAt: 10_000 } : { kind: "denied" },
    subscribe(changed) { listeners.add(changed); return () => { listeners.delete(changed); }; },
  };
  return { access, revoke: () => { revoked = true; for (const changed of listeners) { changed(); } } };
}

function once(operation: () => Promise<void>) {
  let pending: Promise<void> | undefined;
  return () => pending ??= Promise.resolve().then(operation).catch((error: unknown) => {
    pending = undefined;
    throw error;
  });
}

function admitted(value: DraftAdmission) { assert.equal(value.kind, "admitted"); return value; }
function available(value: NoteRead) { assert.equal(value.kind, "available"); return value.value; }

async function original(database: CommonPowerSyncDatabase) {
  const head = await database.getNextCrudTransaction();
  assert.ok(head !== null && head.crud.length === 1);
  const entry = head.crud[0];
  assert.ok(entry !== undefined && entry.table === "command_intents");
  return { bytes: head.crud, command: decodeNotesCommand(entry.id, entry.opData) };
}

/** Prepare the historical projection through the public native API, not a fake receipt.
 * This journey qualifies owner restore/queue custody; real projection delivery has
 * its separate existing PostgreSQL/PowerSync and Chromium qualification. */
async function seedProjection(database: CommonPowerSyncDatabase, pool: Pool, noteId: string) {
  const row = (await pool.query<{ title: string; revision: number }>(
    "SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows[0];
  assert.ok(row !== undefined);
  await database.execute("INSERT INTO notes (id, title, revision) VALUES (?, ?, ?)", [noteId, row.title, row.revision]);
  const setup = await database.getNextCrudTransaction();
  assert.ok(setup !== null && setup.crud.every((entry) => entry.table === "notes"));
  await setup.complete();
}

async function nativeHost(
  database: CommonPowerSyncDatabase, owner: NotesAuthorityTestHandle,
  binding: NotesRecoveryBinding, clock: NotesRecoveryClock,
  options: { readonly storeOrigin?: NotesRecoveryStoreOrigin; readonly initialSession?: string | null } = {},
) {
  const { storeOrigin } = options;
  const access = cachedAccess(clock);
  let active = true;
  let session: string | undefined = (options.initialSession === undefined ? owner.session : options.initialSession) ?? undefined;
  let ownerQueries = 0;
  const assertCurrent = () => { assert.ok(active && access.access.current().kind === "allowed", "captured native scope must still be current"); };
  const authority = createNotesAuthorityRecovery(owner.api, binding, () => ({
    session, assertCurrent, onAccessDenied: access.revoke,
  }));
  let recovery: PreparedNotesRecovery;
  try {
    recovery = await prepareNotesRecovery(database, {
      binding, access: access.access, clock,
      ...(storeOrigin === undefined ? {} : { storeOrigin }),
      authority: {
        inspectAuthority() { ownerQueries++; return authority.inspectAuthority(); },
        resolveCommandOutcome(command) { ownerQueries++; return authority.resolveCommandOutcome(command); },
      },
    });
  } catch (failure) {
    try { await database.close(); }
    catch (cleanupFailure) {
      throw new AggregateError([failure, cleanupFailure], "Native recovery preparation failed", { cause: cleanupFailure });
    }
    throw failure;
  }
  const notes = createNotesClient(database, access.access, { version: 2, recovery });
  return {
    database, recovery, notes, authority, access,
    queries: () => ownerQueries,
    setSession(value: string | undefined) { session = value; },
    upload(selection: NoteRecoverySelection) {
      return connector(owner.api, () => session, access.revoke, { prepared: recovery, selection, assertCurrent }).uploadData(database);
    },
    close: once(async () => {
      active = false;
      await notes.close();
      await recovery.close();
      if (!database.closed) { await database.close(); }
    }),
  };
}

async function sendDirect(owner: NotesAuthorityTestHandle, command: RecordedNoteRename) {
  return fetch(new URL("/rename", owner.api), {
    method: "POST",
    headers: { Authorization: "Bearer " + owner.session, "Content-Type": "application/json" },
    body: JSON.stringify(command.command),
  });
}

async function noteRow(pool: Pool, noteId: string) {
  return (await pool.query<{ title: string; revision: number }>("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows;
}

interface RetentionJourney {
  readonly setup: Awaited<ReturnType<typeof createPgRestoreFixture>>;
  readonly time: ReturnType<typeof controlledClock>;
  readonly binding: NotesRecoveryBinding;
  readonly signingKey: Uint8Array;
  readonly endpoint: string;
  readonly cleanup: (() => Promise<void>)[];
}

async function acceptOriginalsAndSnapshot(journey: RetentionJourney) {
  const { setup, time, binding, signingKey, endpoint, cleanup } = journey;
  assert.match(setup.versions.server ?? "", /^18\.7\b/u);
  const ownerA = await startAuthority(setup.source, endpoint, signingKey, {
    recovery: { targetId: binding.targetId, clock: time.clock, policy },
  });
  const stopA = once(ownerA.close);
  cleanup.push(stopA);
  ownerA.activateFreshTarget(); // The harness just provisioned this exact new Target/database.
  const qNote = randomUUID();
  const rNote = randomUUID();
  const freshNote = randomUUID();
  await setup.source.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, $4, 'Q original', 1), ($2, $4, 'R original', 1), ($3, $4, 'fresh original', 1)",
    [qNote, rNote, freshNote, binding.actorId]);

  const rStore = await createFreshNotesTestStore(binding);
  cleanup.push(rStore.cleanup);
  const r = await nativeHost(rStore.db, ownerA, binding, time.clock, { storeOrigin: rStore.storeOrigin });
  cleanup.push(r.close);
  await seedProjection(r.database, setup.source, rNote);
  assert.deepEqual(await r.notes.saveDraft({ noteId: rNote, title: "R accepted", expectedDraftRevision: 0 }), { kind: "saved", revision: 1 });
  const rAdmission = admitted(await r.notes.submitDraft({ noteId: rNote, draftRevision: 1 }));
  const rSelection = { noteId: rNote, requestId: rAdmission.requestId };
  const rOriginal = await original(r.database);
  ownerA.loseNextAcknowledgement();
  await assert.rejects(r.upload(rSelection), (error: unknown) =>
    error instanceof NotesRecoveryFailure && error.outcome.kind === "unknown"); // Actual post-commit response loss.
  assert.deepEqual(await noteRow(setup.source, rNote), [{ title: "R accepted", revision: 2 }]);
  const rAttempts = ownerA.attempts.get(rAdmission.requestId);
  const knownR = await r.notes.resolveCommandOutcome(rSelection);
  assert.equal(knownR.kind, "settled");
  assert.deepEqual((await original(r.database)).bytes, rOriginal.bytes, "read-only Check cannot acknowledge native work");
  assert.equal(ownerA.attempts.get(rAdmission.requestId), rAttempts);
  assert.deepEqual(await r.notes.saveDraft({ noteId: rNote, title: "R newer draft", expectedDraftRevision: 1 }), { kind: "saved", revision: 2 });

  // This engine artifact contains R's authentic terminal receipt, but predates Q.
  const snapshot = await setup.snapshot();
  const snapshotSha256 = createHash("sha256").update(snapshot).digest("hex");

  const qStore = await createFreshNotesTestStore(binding);
  cleanup.push(qStore.cleanup);
  const q = await nativeHost(qStore.db, ownerA, binding, time.clock, { storeOrigin: qStore.storeOrigin });
  cleanup.push(q.close);
  await seedProjection(q.database, setup.source, qNote);
  const initialScope = q.recovery.current();
  assert.equal(initialScope.admission.kind, "open");
  assert.equal(initialScope.admission.window.validUntil, 100);
  assert.deepEqual(await q.notes.saveDraft({ noteId: qNote, title: "Q first offline", expectedDraftRevision: 0 }), { kind: "saved", revision: 1 });
  const qAdmission = admitted(await q.notes.submitDraft({ noteId: qNote, draftRevision: 1 }));
  const qSelection = { noteId: qNote, requestId: qAdmission.requestId };
  const qOriginal = await original(q.database);
  assert.equal(qOriginal.command.format, "bounded-v2");
  assert.equal(qOriginal.command.command.recovery.validUntil, 100);
  const absent = await q.notes.resolveCommandOutcome(qSelection);
  assert.equal(absent.kind, "not-seen");
  assert.equal(absent.coverageThrough, 112);
  assert.equal(ownerA.attempts.has(qAdmission.requestId), false);
  assert.deepEqual(await q.notes.saveDraft({ noteId: qNote, title: "Q newer D2", expectedDraftRevision: 1 }), { kind: "saved", revision: 2 });
  ownerA.loseNextAcknowledgement();
  await assert.rejects(q.upload(qSelection), (error: unknown) =>
    error instanceof NotesRecoveryFailure && error.outcome.kind === "unknown");
  assert.deepEqual(await noteRow(setup.source, qNote), [{ title: "Q first offline", revision: 2 }]);
  assert.deepEqual((await original(q.database)).bytes, qOriginal.bytes);
  assert.equal(available(await q.notes.read(qNote)).draft?.title, "Q newer D2");
  return {
    ownerA, stopA, qNote, rNote, freshNote, qStore, rStore, q, r,
    qAdmission, rAdmission, qSelection, rSelection,
    qOriginal: { bytes: qOriginal.bytes, command: qOriginal.command },
    rOriginal, knownR, snapshot, snapshotSha256,
  };
}

type AcceptedOriginals = Awaited<ReturnType<typeof acceptOriginalsAndSnapshot>>;
type NativeHost = Awaited<ReturnType<typeof nativeHost>>;

async function qualifyRetentionBoundaries(journey: RetentionJourney, originals: AcceptedOriginals) {
  const { setup, time, binding, cleanup } = journey;
  const { ownerA, q, qNote, qAdmission, qOriginal, freshNote } = originals;
  time.set(100);
  assert.equal((await q.authority.resolveCommandOutcome(qOriginal.command)).kind, "settled", "D does not erase a known result");
  const atDeadline: RecordedNoteRename = { format: "bounded-v2", command: {
    ...qOriginal.command.command, requestId: randomUUID(), expectedRevision: 2, title: "must not apply at D",
  } };
  const atDeadlineResponse = await sendDirect(ownerA, atDeadline);
  assert.equal(atDeadlineResponse.status, 409, "fresh admission is strictly before D");
  assert.deepEqual(await atDeadlineResponse.json(), {
    kind: "held", reason: { code: "notes.command-validity-expired", validUntil: 100 },
  });
  assert.deepEqual(await noteRow(setup.source, qNote), [{ title: "Q first offline", revision: 2 }]);

  time.set(110);
  const expiredBeforeGc = await q.authority.resolveCommandOutcome(qOriginal.command);
  assert.equal(expiredBeforeGc.kind, "expired");
  assert.deepEqual((await setup.source.query("SELECT status FROM command_receipts WHERE actor = $1 AND request_id = $2", [binding.actorId, qAdmission.requestId])).rows,
    [{ status: "committed" }], "full result expires logically before collection removes its physical value");
  time.set(111);
  assert.ok((await ownerA.collectReceipts()).compacted >= 2);
  const compacted = await q.authority.resolveCommandOutcome(qOriginal.command);
  assert.equal(compacted.kind, "expired");
  assert.equal(compacted.basis, "retained-reuse-guard");
  const changedDeadline: RecordedNoteRename = { format: "bounded-v2", command: {
    ...qOriginal.command.command, recovery: { ...qOriginal.command.command.recovery, validUntil: 121 },
  } };
  const changedResponse = await sendDirect(ownerA, changedDeadline);
  assert.equal(changedResponse.status, 409, "a refreshed deadline cannot replace a retained original fingerprint");
  assert.deepEqual(await changedResponse.json(), { kind: "refused", reason: { code: "notes.request-fingerprint-conflict" } });
  assert.deepEqual(await noteRow(setup.source, qNote), [{ title: "Q first offline", revision: 2 }]);

  // A later distinct command can use a renewed window in this same incarnation.
  const freshStore = await createFreshNotesTestStore(binding);
  cleanup.push(freshStore.cleanup);
  let fresh = await nativeHost(freshStore.db, ownerA, binding, time.clock, { storeOrigin: freshStore.storeOrigin });
  cleanup.push(fresh.close);
  await seedProjection(fresh.database, setup.source, freshNote);
  await fresh.notes.saveDraft({ noteId: freshNote, title: "new window offline draft", expectedDraftRevision: 0 });
  await fresh.close();
  fresh = await nativeHost(await openClient(freshStore.filename), ownerA, binding, time.clock, { initialSession: null });
  cleanup.push(fresh.close);
  assert.equal(fresh.queries(), 0, "ordinary hydration does not request new authority facts");
  const lastKnown = fresh.recovery.current();
  assert.equal(lastKnown.admission.kind, "open");
  assert.equal(lastKnown.admission.basis, "last-known");
  assert.equal(lastKnown.admission.window.validUntil, 121);
  const next = admitted(await fresh.notes.submitDraft({ noteId: freshNote, draftRevision: 1 }));
  const freshOriginal = await original(fresh.database);
  assert.equal(freshOriginal.command.format, "bounded-v2");
  assert.equal(freshOriginal.command.command.recovery.validUntil, 121);
  assert.equal(fresh.queries(), 0, "cold offline admission uses the unchanged retained window");
  fresh.setSession(ownerA.session);
  await fresh.upload({ noteId: freshNote, requestId: next.requestId });
  assert.equal(await fresh.database.getNextCrudTransaction(), null);
  assert.deepEqual(await noteRow(setup.source, freshNote), [{ title: "new window offline draft", revision: 2 }]);

  time.set(112);
  assert.ok((await ownerA.collectReceipts()).removed >= 2, "guards become collectible exactly at G");
  time.set(113);
  const uncovered = await q.authority.resolveCommandOutcome(qOriginal.command);
  assert.equal(uncovered.kind, "expired");
  assert.equal(uncovered.basis, "history-no-longer-covered");
  const replayAfterGc = await sendDirect(ownerA, qOriginal.command);
  assert.equal(replayAfterGc.status, 409);
  assert.deepEqual(await replayAfterGc.json(), {
    kind: "held", reason: { code: "notes.command-validity-expired", validUntil: 100 },
  });
  assert.equal((await setup.source.query("SELECT request_id FROM command_receipts WHERE actor = $1 AND request_id = $2", [binding.actorId, qAdmission.requestId])).rowCount, 0);
  assert.deepEqual(await noteRow(setup.source, qNote), [{ title: "Q first offline", revision: 2 }]);
  assert.deepEqual((await original(q.database)).bytes, qOriginal.bytes, "retention expiry never edits the native command");
  return fresh;
}

async function restoreOwnerAndHoldOriginal(journey: RetentionJourney, originals: AcceptedOriginals, fresh: NativeHost) {
  const { setup, time, binding, signingKey, endpoint, cleanup } = journey;
  const { r, ownerA, stopA, snapshot, qStore, qNote, qAdmission, qOriginal, qSelection } = originals;
  let q = originals.q;
  await q.close();
  await r.close();
  await fresh.close();
  await stopA();
  await setup.stopSource();
  await setup.restore(snapshot);
  time.set(95); // Restore refusal must hold even before Q's original deadline.
  const ownerB = await startAuthority(setup.restored, endpoint, signingKey, {
    recovery: { targetId: binding.targetId, clock: time.clock, policy },
  });
  cleanup.push(once(ownerB.close));
  assert.notEqual(ownerB.incarnation, ownerA.incarnation);
  // No fresh-Target activation: this is the same Target with restored history.
  assert.deepEqual(await noteRow(setup.restored, qNote), [{ title: "Q original", revision: 1 }]);
  assert.equal((await setup.restored.query("SELECT request_id FROM command_receipts WHERE actor = $1 AND request_id = $2", [binding.actorId, qAdmission.requestId])).rowCount, 0);

  q = await nativeHost(await openClient(qStore.filename), ownerB, binding, time.clock);
  cleanup.push(q.close);
  const restoredScope = await q.recovery.refreshAuthority();
  assert.equal(restoredScope.kind, "available");
  assert.equal(restoredScope.admission.kind, "closed");
  const unknownQ = await q.notes.resolveCommandOutcome(qSelection);
  assert.equal(unknownQ.kind, "continuity-unconfirmed");
  await assert.rejects(q.upload(qSelection), (error: unknown) =>
    error instanceof NotesRecoveryFailure && error.outcome.kind === "held" && error.outcome.reason.code === "notes.continuity-unconfirmed");
  const bypass = await sendDirect(ownerB, qOriginal.command);
  assert.equal(bypass.status, 409, "the receiver independently fences bypass attempts");
  assert.deepEqual(await bypass.json(), { kind: "held", reason: { code: "notes.continuity-unconfirmed" } });
  assert.deepEqual(await noteRow(setup.restored, qNote), [{ title: "Q original", revision: 1 }]);
  assert.equal((await setup.restored.query("SELECT request_id FROM command_receipts WHERE actor = $1 AND request_id = $2", [binding.actorId, qAdmission.requestId])).rowCount, 0);
  assert.deepEqual((await original(q.database)).bytes, qOriginal.bytes);
  const heldQ = available(await q.notes.read(qNote));
  assert.equal(heldQ.draft?.title, "Q newer D2");
  assert.equal(heldQ.scopeRecovery?.projectionContinuity, "unconfirmed");
  assert.equal(heldQ.actions.includes("submit"), false);
  assert.deepEqual(await q.notes.saveDraft({ noteId: qNote, title: "Q editable D3 after restore", expectedDraftRevision: 2 }), { kind: "saved", revision: 3 });
  const exported = await q.notes.exportDraft(qNote);
  assert.equal(exported.kind, "exported");
  assert.match(exported.text, /Q editable D3 after restore/u);

  // A real old-profile native command has no invented recovery metadata when
  // the new profile opens that existing store against the closed receiver.
  const legacyStore = await createFreshNotesTestStore(binding);
  cleanup.push(legacyStore.cleanup);
  const legacyAccess = cachedAccess(time.clock);
  const oldNotes = createNotesClient(legacyStore.db, legacyAccess.access);
  await seedProjection(legacyStore.db, setup.restored, qNote);
  await oldNotes.saveDraft({ noteId: qNote, title: "legacy saved input", expectedDraftRevision: 0 });
  const legacyAdmission = admitted(await oldNotes.submitDraft({ noteId: qNote, draftRevision: 1 }));
  await oldNotes.close();
  const legacy = await nativeHost(legacyStore.db, ownerB, binding, time.clock);
  cleanup.push(legacy.close);
  const legacyOriginal = await original(legacy.database);
  assert.equal(legacyOriginal.command.format, "legacy");
  const legacySelection = { noteId: qNote, requestId: legacyAdmission.requestId };
  assert.deepEqual(await legacy.notes.resolveCommandOutcome(legacySelection), {
    kind: "continuity-unconfirmed", cause: "legacy-command-unqualified",
  });
  await assert.rejects(legacy.upload(legacySelection), (error: unknown) =>
    error instanceof NotesRecoveryFailure && error.outcome.kind === "held" && error.outcome.reason.code === "notes.legacy-command-unqualified");
  assert.deepEqual((await original(legacy.database)).bytes, legacyOriginal.bytes);
  assert.equal(available(await legacy.notes.read(qNote)).draft?.title, "legacy saved input");
  assert.equal(ownerB.attempts.has(legacyAdmission.requestId), false);
  await legacy.close();
  return { ownerB, q };
}

async function qualifyRetainedReceipt(
  journey: RetentionJourney, originals: AcceptedOriginals,
  restored: Awaited<ReturnType<typeof restoreOwnerAndHoldOriginal>>,
) {
  const { time, binding, cleanup } = journey;
  const { rStore, rNote, rOriginal, rSelection, rAdmission, knownR, qNote, qOriginal } = originals;
  const { ownerB, q } = restored;
  let r = await nativeHost(await openClient(rStore.filename), ownerB, binding, time.clock);
  cleanup.push(r.close);
  await r.recovery.refreshAuthority(); // Persist the scope hold before any receipt-only progress.
  assert.equal(r.recovery.current().admission.kind, "held");
  const retainedR = await r.authority.resolveCommandOutcome(rOriginal.command);
  assert.equal(retainedR.kind, "settled", "a full matching owner receipt remains readable under closed admission");
  assert.deepEqual(retainedR, knownR);
  await r.close();
  r = await nativeHost(await openClient(rStore.filename), ownerB, binding, time.clock, { initialSession: null });
  cleanup.push(r.close);
  assert.equal(r.queries(), 0);
  await r.upload(rSelection);
  assert.equal(r.queries(), 0, "fully bound local custody finishes without any owner query or bearer");
  assert.equal(ownerB.attempts.has(rAdmission.requestId), false, "receipt-only completion cannot resubmit the old effect");
  assert.equal(await r.database.getNextCrudTransaction(), null);
  assert.equal(r.recovery.current().admission.kind, "held");
  assert.equal(available(await r.notes.read(rNote)).draft?.title, "R newer draft");
  await r.close();
  r = await nativeHost(await openClient(rStore.filename), ownerB, binding, time.clock, { initialSession: null });
  cleanup.push(r.close);
  assert.equal(await r.database.getNextCrudTransaction(), null);
  assert.equal(r.recovery.current().admission.kind, "held", "empty FIFO and offline reopen cannot clear continuity hold");
  assert.equal(available(await r.notes.read(randomUUID())).scopeRecovery?.projectionContinuity, "unconfirmed", "scope protection also covers notes without a submission");
  assert.deepEqual(await r.notes.saveDraft({ noteId: rNote, title: "R edited while held", expectedDraftRevision: 2 }), { kind: "saved", revision: 3 });
  assert.equal((await r.notes.exportDraft(rNote)).kind, "exported");
  assert.equal((await r.notes.submitDraft({ noteId: rNote, draftRevision: 3 })).kind, "refused");

  ownerB.setSessionAccess(ownerB.session, { allowed: false });
  await q.recovery.refreshAuthority();
  assert.equal(q.access.access.current().kind, "denied");
  assert.equal((await q.notes.read(qNote)).kind, "unavailable");
  assert.equal((await q.notes.exportDraft(qNote)).kind, "refused");
  assert.deepEqual((await original(q.database)).bytes, qOriginal.bytes);
}

await test("actual PG snapshot restore fences an unknown original and retains drafts and receipt-only recovery", { timeout: 300_000 }, async (t) => {
  const encodedKey = process.env.PS_CLIENT_AUTH_KEY;
  assert.ok(encodedKey !== undefined && encodedKey.length > 0, "Run the isolated service fixture");
  const cleanup: (() => Promise<void>)[] = [];
  const setup = await createPgRestoreFixture();
  cleanup.push(setup.close);
  const journey: RetentionJourney = {
    setup, cleanup, time: controlledClock(90),
    binding: { targetId: "notes-retention-" + randomUUID(), actorId: "fixture-owner" },
    signingKey: Buffer.from(encodedKey, "base64url"),
    // Isolated owner DBs have no replication endpoint. The existing service
    // journey separately qualifies that transport and projection.
    endpoint: "http://127.0.0.1:0",
  };
  const failures: unknown[] = [];
  try {
    const originals = await acceptOriginalsAndSnapshot(journey);
    const fresh = await qualifyRetentionBoundaries(journey, originals);
    const restored = await restoreOwnerAndHoldOriginal(journey, originals, fresh);
    await qualifyRestoredProjection(t, setup, {
      signingKey: journey.signingKey, snapshotSha256: originals.snapshotSha256,
      authority: { recovery: { targetId: journey.binding.targetId, clock: journey.time.clock, policy } },
    }, cleanup);
    assert.deepEqual((await original(restored.q.database)).bytes, originals.qOriginal.bytes,
      "fresh restored projection does not rebind or drain the original held queue");
    assert.equal(restored.q.recovery.current().admission.kind, "held");
    await qualifyRetainedReceipt(journey, originals, restored);
    const { ownerA, snapshot, snapshotSha256 } = originals;
    const { ownerB } = restored;
    const receipt = {
      qualification: "notes-owner-retention-and-native-restore",
      sourceRevision: process.env.SYNC_QUALIFICATION_SOURCE_SHA ?? null,
      engines: setup.versions,
      snapshot: { sha256: snapshotSha256, bytes: snapshot.byteLength },
      boundaries: { acceptedAt: 90, validUntil: 100, resultExpiresAt: 110, reuseDetectionExpiresAt: 112, restoredAt: 95 },
      originalIncarnation: ownerA.incarnation,
      restoredIncarnation: ownerB.incarnation,
      verified: ["actual-pg-dump-restore", "lost-ack-one-effect", "logical-result-expiry-before-gc", "retained-fingerprint",
        "expired-original-after-guard-gc", "renewed-window-distinct-command", "cold-offline-within-window",
        "restored-unknown-held", "receiver-bypass-refused", "legacy-original-held", "newer-draft-export", "closed-owner-receipt",
        "local-receipt-without-bearer-or-network", "empty-fifo-reopen-sticky-hold", "current-access-revocation"],
      restoredReplicationQualified: false,
    };
    const output = process.env.SYNC_QUALIFICATION_OUTPUT;
    if (output !== undefined) {
      await mkdir(output, { recursive: true });
      await writeFile(join(output, "notes-before-command.dump"), snapshot);
      await writeFile(join(output, "retention-restore.json"), JSON.stringify(receipt, null, 2) + "\n");
    }
    t.diagnostic(JSON.stringify(receipt));
  } catch (failure) { failures.push(failure); }
  for (const close of cleanup.toReversed()) {
    try { await close(); } catch (failure) { failures.push(failure); }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, "Retention journey or cleanup failed", { cause: failures[0] });
  }
});
