import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { CommonPowerSyncDatabase } from "@powersync/common";
import { openClient } from "./client.ts";
import { connector } from "./notes.ts";
import { createNotesClient } from "./notes-client.ts";
import { observeNote } from "./notes-client.observation.ts";
import type { NoteRead, NotesAccess } from "./notes-client.contracts.ts";
import { prepareNotesRecovery } from "./notes-recovery.ts";
import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";
import { decodeNotesCommand } from "./notes-recovery.validation.ts";
import { createFreshNotesTestStore } from "./notes-recovery.test-support.ts";
import type { NotesRecoveryClock } from "./notes-recovery.composition-contracts.ts";
import type { NoteAuthorityRead, NoteOutcomeLookup, NoteRetainedOutcome, RecordedNoteRename } from "./notes-recovery.contracts.ts";

const binding = { targetId: "native-recovery-test-target", actorId: "native-recovery-test-actor" };
const allowed: NotesAccess = { current: () => ({ kind: "allowed", expiresAt: 200 }), subscribe: () => () => {} };
const noCredentials = (): undefined => {};

function testClock() {
  let instant = 90;
  const deadlines = new Map<() => void, number>();
  const clock: NotesRecoveryClock = {
    now: () => instant,
    scheduleAt(deadline, changed) { deadlines.set(changed, deadline); return () => { deadlines.delete(changed); }; },
  };
  return { clock, advance(next: number) {
    instant = next;
    for (const [changed, deadline] of deadlines) {
      if (deadline <= instant) { deadlines.delete(changed); changed(); }
    }
  } };
}

function ownerObservation(checkedAt: number, closed = false): NoteAuthorityRead {
  return { kind: "available", ...binding, incarnation: "native-first-incarnation", checkedAt,
    admission: closed ? { kind: "closed", reason: "continuity-unconfirmed" }
      : { kind: "open", window: { incarnation: "native-first-incarnation", validUntil: checkedAt + 10 } } };
}

function available(value: NoteRead) { assert.equal(value.kind, "available"); return value.value; }

/** Local projection setup only; actual PG owner/restore is a separate journey. */
async function seedProjection(database: CommonPowerSyncDatabase, noteId: string, title = "original", revision = 1) {
  await database.execute("INSERT OR REPLACE INTO notes (id, title, revision) VALUES (?, ?, ?)", [noteId, title, revision]);
  const setup = await database.getNextCrudTransaction();
  assert.ok(setup !== null && setup.crud.every((entry) => entry.table === "notes"));
  await setup.complete();
}

async function pendingOriginal(database: CommonPowerSyncDatabase) {
  const transaction = await database.getNextCrudTransaction();
  assert.ok(transaction !== null && transaction.crud.length === 1 && transaction.crud[0] !== undefined);
  const first = transaction.crud[0];
  return { original: decodeNotesCommand(first.id, first.opData), bytes: transaction.crud };
}

function receiptFor(original: RecordedNoteRename): NoteRetainedOutcome {
  return { request: { ...binding, descriptor: "notes.rename.v1", requestId: original.command.requestId }, original,
    result: { status: "committed", acceptedRevision: original.command.expectedRevision + 1 },
    retention: original.format === "legacy" ? { kind: "legacy-unqualified" }
      : { kind: "bounded", resultExpiresAt: 110, reuseDetectionExpiresAt: 112 } };
}

function failsWith(kind: string, code: string) {
  return (error: unknown) => error instanceof NotesRecoveryFailure && error.outcome.kind === kind && error.outcome.reason.code === code;
}

function failedClock(): never {
  throw new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.invalid-command-window" } });
}

await test("watch publishes unavailable when the recovery clock fails at read or dispatch", { timeout: 30_000 }, async () => {
  const clock = testClock();
  const store = await createFreshNotesTestStore(binding);
  const authority = {
    inspectAuthority: async () => ownerObservation(clock.clock.now()),
    resolveCommandOutcome: async (): Promise<NoteOutcomeLookup> => ({ kind: "unknown", reason: { code: "notes.recovery-transport-unavailable" } }),
  };
  const recovery = await prepareNotesRecovery(store.db, { binding, access: allowed, authority, clock: clock.clock, storeOrigin: store.storeOrigin });
  const noteId = randomUUID();
  try {
    await seedProjection(store.db, noteId);
    for (const phase of ["read", "dispatch"] as const) {
      const notes = createNotesClient(store.db, allowed, { recovery: phase === "read"
        ? { ...recovery, current: failedClock } : recovery });
      let dispatchReads = 0;
      try {
        const observed = Promise.withResolvers<NoteRead>();
        const watch = observeNote(store.db, allowed, { noteId, changed: observed.resolve }, {
          read: (id) => notes.read(id), guard: () => null, isClosed: () => false, remove: () => {},
          recovery: { ...recovery, current() { dispatchReads++; return failedClock(); } },
        });
        try {
          assert.deepEqual(await observed.promise, { kind: "unavailable", reason: { code: "notes.invalid-command-window" } });
          assert.equal(dispatchReads, phase === "read" ? 0 : 1,
            "only available reads attempt the fresh dispatch fence");
        } finally { await watch.close(); }
      } finally { await notes.close(); }
    }
  } finally { await recovery.close(); await store.cleanup(); }
});

await test("offline reopen restores only the retained window; renewal never extends an already queued original", { timeout: 30_000 }, async () => {
  const clock = testClock();
  const store = await createFreshNotesTestStore(binding);
  let calls = 0;
  const authority = {
    inspectAuthority: async () => { calls += 1; return ownerObservation(clock.clock.now()); },
    resolveCommandOutcome: async (): Promise<NoteOutcomeLookup> => { throw new Error("No outcome query in this local journey"); },
  };
  let database = store.db;
  let recovery = await prepareNotesRecovery(database, { binding, access: allowed, authority, clock: clock.clock, storeOrigin: store.storeOrigin });
  let notes = createNotesClient(database, allowed, { recovery });
  const noteId = randomUUID();
  const otherId = randomUUID();
  try {
    await seedProjection(database, noteId);
    await seedProjection(database, otherId);
    await notes.saveDraft({ noteId, title: "D1 original", expectedDraftRevision: 0 });
    assert.equal((await notes.submitDraft({ noteId, draftRevision: 1 })).kind, "admitted");
    await notes.saveDraft({ noteId, title: "D2 retained", expectedDraftRevision: 1 });
    const original = await pendingOriginal(database);
    assert.equal(original.original.format, "bounded-v2");
    assert.equal(original.original.command.recovery.validUntil, 100);
    await notes.close(); await recovery.close(); await database.close();
    const beforeReopenCalls = calls;
    database = await openClient(store.filename);
    recovery = await prepareNotesRecovery(database, { binding, access: allowed, authority, clock: clock.clock });
    notes = createNotesClient(database, allowed, { recovery });
    assert.equal(calls, beforeReopenCalls, "ordinary hydration is local-only");
    const cached = recovery.current();
    assert.equal(cached.admission.kind, "open");
    assert.equal(cached.admission.basis, "last-known");
    await notes.saveDraft({ noteId: otherId, title: "offline within retained D", expectedDraftRevision: 0 });
    assert.equal((await notes.submitDraft({ noteId: otherId, draftRevision: 1 })).kind, "admitted");
    assert.equal(calls, beforeReopenCalls, "bounded offline admission performs no owner query");
    clock.advance(95);
    await recovery.refreshAuthority();
    const renewed = recovery.current();
    assert.equal(renewed.admission.kind, "open");
    assert.equal(renewed.admission.window.validUntil, 105);
    const first = Promise.withResolvers<void>();
    const expired = Promise.withResolvers<NoteRead>();
    const watch = notes.watch(noteId, (value) => {
      first.resolve();
      if (value.kind === "available" && value.value.commandRecovery?.dispatch.kind === "held" &&
          value.value.commandRecovery.dispatch.reason.code === "notes.command-validity-expired") { expired.resolve(value); }
    });
    await first.promise;
    clock.advance(100);
    const value = available(await expired.promise);
    assert.equal(value.scopeRecovery?.admission.kind, "open", "renewed scope can outlive the original D");
    assert.deepEqual(value.commandRecovery?.dispatch, { kind: "held", reason: { code: "notes.command-validity-expired", validUntil: 100 } });
    assert.deepEqual(value.commandRecovery.actions, ["check-original-outcome"]);
    assert.equal(value.draft?.title, "D2 retained");
    assert.deepEqual((await pendingOriginal(database)).bytes, original.bytes);
    await watch.close();
  } finally { await notes.close(); await recovery.close(); await database.close(); await store.cleanup(); }
});

await test("full local receipt completes the original without credentials while sticky scope hold survives an empty FIFO reopen", { timeout: 30_000 }, async () => {
  const clock = testClock();
  const store = await createFreshNotesTestStore(binding);
  let closed = false;
  let retained: NoteRetainedOutcome | null = null;
  let queriesAllowed = true;
  const authority = {
    inspectAuthority: async () => { assert.ok(queriesAllowed, "no HTTP/owner query on local receipt pass"); return ownerObservation(clock.clock.now(), closed); },
    resolveCommandOutcome: async (): Promise<NoteOutcomeLookup> => {
      assert.ok(queriesAllowed); assert.ok(retained !== null); return { kind: "settled", receipt: retained };
    },
  };
  let database = store.db;
  let recovery = await prepareNotesRecovery(database, { binding, access: allowed, authority, clock: clock.clock, storeOrigin: store.storeOrigin });
  let notes = createNotesClient(database, allowed, { recovery });
  const noteId = randomUUID();
  try {
    await seedProjection(database, noteId);
    await notes.saveDraft({ noteId, title: "D1 accepted", expectedDraftRevision: 0 });
    const admission = await notes.submitDraft({ noteId, draftRevision: 1 });
    assert.equal(admission.kind, "admitted");
    const selection = { noteId, requestId: admission.requestId };
    const pending = await pendingOriginal(database);
    retained = receiptFor(pending.original);
    await notes.saveDraft({ noteId, title: "D2 newer", expectedDraftRevision: 1 });
    assert.deepEqual(await notes.resolveCommandOutcome({ noteId: noteId.toUpperCase(),
      requestId: selection.requestId.toUpperCase() }), { kind: "settled", receipt: retained });
    assert.deepEqual((await pendingOriginal(database)).bytes, pending.bytes, "read-only result check never completes the queue");
    closed = true;
    await recovery.refreshAuthority();
    assert.equal(recovery.current().admission.kind, "held");
    const queuedLookup = notes.resolveCommandOutcome(selection);
    const closingNotes = notes.close();
    assert.deepEqual(await queuedLookup, { kind: "unavailable", reason: { code: "notes.scope-closed" } },
      "Notes sealing fences a queued lookup even while its borrowed recovery context is still open");
    await closingNotes; await recovery.close(); await database.close();
    queriesAllowed = false;
    database = await openClient(store.filename);
    recovery = await prepareNotesRecovery(database, { binding, access: allowed, authority, clock: clock.clock });
    notes = createNotesClient(database, allowed, { recovery });
    const pass = connector("http://127.0.0.1:1", noCredentials, () => assert.fail("No credentials used"),
      { prepared: recovery, selection, assertCurrent: () => {} });
    assert.equal(retained.original.format, "bounded-v2");
    const corruptions: readonly NoteRetainedOutcome[] = [
      { ...retained, request: { ...retained.request, actorId: "different-actor" } },
      { ...retained, request: { ...retained.request, targetId: "different-target" } },
      { ...retained, original: { format: "bounded-v2", command: { ...retained.original.command, title: "different submitted title" } } },
      { ...retained, original: { format: "legacy", command: {
        requestId: retained.original.command.requestId, noteId: retained.original.command.noteId,
        expectedRevision: retained.original.command.expectedRevision, title: retained.original.command.title,
      } }, retention: { kind: "legacy-unqualified" } },
    ];
    for (const mismatched of corruptions) {
      await database.execute("UPDATE receipts SET recovery_receipt = ? WHERE id = ?", [JSON.stringify(mismatched), selection.requestId]);
      const corrupted = available(await notes.read(noteId));
      assert.deepEqual(corrupted.commandRecovery?.outcome, { kind: "refused", reason: { code: "notes.request-fingerprint-conflict" } });
      assert.deepEqual(corrupted.commandRecovery.dispatch, { kind: "held", reason: { code: "notes.request-fingerprint-conflict" } });
      assert.equal(corrupted.draft?.title, "D2 newer");
      assert.equal((await notes.exportDraft(noteId)).kind, "exported");
      await assert.rejects(pass.uploadData(database), failsWith("refused", "notes.request-fingerprint-conflict"));
      assert.deepEqual((await pendingOriginal(database)).bytes, pending.bytes);
    }
    await database.execute("UPDATE receipts SET recovery_receipt = ? WHERE id = ?", [JSON.stringify(retained), selection.requestId]);
    const wrongHead = connector("http://127.0.0.1:1", noCredentials, () => {},
      { prepared: recovery, selection: { noteId, requestId: randomUUID() }, assertCurrent: () => {} });
    await assert.rejects(wrongHead.uploadData(database), failsWith("refused", "notes.recovery-not-head"));
    const stalePass = connector("http://127.0.0.1:1", noCredentials, () => {},
      { prepared: recovery, selection, assertCurrent: () => { throw new Error("Generation closed"); } });
    await assert.rejects(stalePass.uploadData(database), failsWith("unavailable", "notes.scope-closed"));
    assert.deepEqual((await pendingOriginal(database)).bytes, pending.bytes);
    await pass.uploadData(database);
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.equal(available(await notes.read(noteId)).commandRecovery?.outcome.kind, "settled");
    await seedProjection(database, noteId, "D1 accepted", 2);
    assert.equal(available(await notes.read(noteId)).submission?.observation, "not-observed");
    await notes.close(); await recovery.close(); await database.close();
    database = await openClient(store.filename);
    recovery = await prepareNotesRecovery(database, { binding, access: allowed, authority, clock: clock.clock });
    notes = createNotesClient(database, allowed, { recovery });
    assert.equal(recovery.current().admission.kind, "held");
    assert.equal(recovery.current().projectionContinuity, "unconfirmed");
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.equal(available(await notes.read(noteId)).draft?.title, "D2 newer");
    assert.equal((await notes.exportDraft(noteId)).kind, "exported");
    assert.deepEqual(await notes.saveDraft({ noteId, title: "D3 in recovery", expectedDraftRevision: 2 }), { kind: "saved", revision: 3 });
    assert.deepEqual(await notes.submitDraft({ noteId, draftRevision: 3 }), { kind: "refused", reason: { code: "notes.continuity-unconfirmed" } });
  } finally { await notes.close(); await recovery.close(); await database.close(); await store.cleanup(); }
});

await test("legacy pending commands without retained evidence stay byte-identical and block new admission", { timeout: 30_000 }, async () => {
  const clock = testClock();
  const store = await createFreshNotesTestStore(binding);
  const authority = {
    inspectAuthority: async () => ownerObservation(clock.clock.now()),
    resolveCommandOutcome: async (original: RecordedNoteRename): Promise<NoteOutcomeLookup> => {
      assert.equal(original.format, "legacy");
      return { kind: "continuity-unconfirmed", cause: "legacy-command-unqualified" };
    },
  };
  const recovery = await prepareNotesRecovery(store.db, { binding, access: allowed, authority, clock: clock.clock, storeOrigin: store.storeOrigin });
  let notes = createNotesClient(store.db, allowed);
  const noteId = randomUUID();
  try {
    await seedProjection(store.db, noteId);
    await notes.saveDraft({ noteId, title: "legacy immutable D1", expectedDraftRevision: 0 });
    const admission = await notes.submitDraft({ noteId, draftRevision: 1 });
    assert.equal(admission.kind, "admitted");
    const pending = await pendingOriginal(store.db);
    assert.equal(pending.original.format, "legacy");
    await notes.saveDraft({ noteId, title: "retained newer D2", expectedDraftRevision: 1 });
    await notes.close();
    notes = createNotesClient(store.db, allowed, { recovery });
    const selection = { noteId, requestId: admission.requestId };
    assert.deepEqual(await notes.resolveCommandOutcome(selection), { kind: "continuity-unconfirmed", cause: "legacy-command-unqualified" });
    const pass = connector("http://127.0.0.1:1", noCredentials, () => {},
      { prepared: recovery, selection, assertCurrent: () => {} });
    await assert.rejects(pass.uploadData(store.db), failsWith("held", "notes.legacy-command-unqualified"));
    assert.deepEqual((await pendingOriginal(store.db)).bytes, pending.bytes);
    const read = available(await notes.read(noteId));
    assert.equal(read.draft?.title, "retained newer D2");
    assert.deepEqual(read.commandRecovery?.dispatch, { kind: "held", reason: { code: "notes.legacy-command-unqualified" } });
    assert.equal((await notes.exportDraft(noteId)).kind, "exported");
    assert.equal(recovery.current().admission.kind, "held");
  } finally { await notes.close(); await recovery.close(); await store.cleanup(); }
});

await test("missing or corrupt existing custody cannot bootstrap through refresh or reused fresh provenance", { timeout: 30_000 }, async () => {
  for (const fault of ["missing", "corrupt"] as const) {
    const clock = testClock();
    const store = await createFreshNotesTestStore(binding);
    let inspections = 0;
    const authority = {
      inspectAuthority: async () => { inspections += 1; return ownerObservation(clock.clock.now()); },
      resolveCommandOutcome: async (): Promise<NoteOutcomeLookup> => ({ kind: "unknown", reason: { code: "notes.recovery-transport-unavailable" } }),
    };
    let recovery = await prepareNotesRecovery(store.db, { binding, access: allowed, authority, clock: clock.clock, storeOrigin: store.storeOrigin });
    let notes = createNotesClient(store.db, allowed, { recovery });
    const noteId = randomUUID();
    try {
      await seedProjection(store.db, noteId);
      await notes.saveDraft({ noteId, title: "draft survives custody failure", expectedDraftRevision: 0 });
      await notes.close(); await recovery.close();
      if (fault === "missing") { await store.db.execute("DELETE FROM notes_recovery_scope WHERE id = 'scope'"); }
      else { await store.db.execute("UPDATE notes_recovery_scope SET valid_until = -1 WHERE id = 'scope'"); }
      const before = await store.db.getAll("SELECT * FROM notes_recovery_scope");
      const beforeInspections = inspections;
      recovery = await prepareNotesRecovery(store.db, { binding, access: allowed, authority, clock: clock.clock });
      notes = createNotesClient(store.db, allowed, { recovery });
      assert.equal(inspections, beforeInspections);
      const held = recovery.current().admission;
      assert.equal(held.kind, "held");
      assert.equal(held.reason.code, fault === "missing" ? "notes.continuity-unconfirmed" : "notes.recovery-contract-unavailable");
      await recovery.refreshAuthority();
      assert.deepEqual(await store.db.getAll("SELECT * FROM notes_recovery_scope"), before);
      assert.equal((await notes.submitDraft({ noteId, draftRevision: 1 })).kind, "refused");
      assert.equal((await notes.exportDraft(noteId)).kind, "exported");
      assert.equal(available(await notes.read(noteId)).draft?.title, "draft survives custody failure");
      await notes.close(); await recovery.close();
      recovery = await prepareNotesRecovery(store.db, { binding, access: allowed, authority, clock: clock.clock, storeOrigin: store.storeOrigin });
      const reused = recovery.current().admission;
      assert.equal(reused.kind, "held");
      assert.equal(reused.reason.code, "notes.recovery-contract-unavailable", "bootstrap misuse is not a SQLite failure");
      assert.deepEqual(await store.db.getAll("SELECT * FROM notes_recovery_scope"), before);
    } finally { await notes.close(); await recovery.close(); await store.cleanup(); }
  }
});

await test("a concurrent open refresh cannot overwrite sticky hold while the real native writer is busy", { timeout: 30_000 }, async () => {
  const clock = testClock();
  const store = await createFreshNotesTestStore(binding);
  let closed = false;
  let armOpenObservation = false;
  const inspectedOpen = Promise.withResolvers<void>();
  const authority = {
    inspectAuthority: async () => {
      if (armOpenObservation && !closed) { inspectedOpen.resolve(); }
      return ownerObservation(clock.clock.now(), closed);
    },
    resolveCommandOutcome: async (): Promise<NoteOutcomeLookup> => ({ kind: "unknown", reason: { code: "notes.recovery-transport-unavailable" } }),
  };
  let recovery = await prepareNotesRecovery(store.db, { binding, access: allowed, authority, clock: clock.clock, storeOrigin: store.storeOrigin });
  const locked = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();
  const stop = recovery.subscribe(() => { if (recovery.current().admission.kind === "held") { held.resolve(); } });
  let writer: Promise<unknown> | undefined;
  try {
    writer = store.db.writeTransaction(async (tx) => {
      await tx.execute("UPDATE notes_recovery_scope SET checked_at = checked_at WHERE id = 'scope'");
      locked.resolve();
      await release.promise;
    });
    await locked.promise;
    clock.advance(95);
    armOpenObservation = true;
    const openRefresh = recovery.refreshAuthority();
    await inspectedOpen.promise;
    // Refresh queues its write before the later closed observation while the
    // real writer is held, exposing a late assignment of captured open state.
    await Promise.resolve();
    closed = true;
    const closedRefresh = recovery.refreshAuthority();
    await held.promise;
    assert.equal(recovery.current().admission.kind, "held", "RAM hold is immediate, before persistence acquires the writer");
    release.resolve();
    await writer;
    await Promise.all([openRefresh, closedRefresh]);
    assert.equal(recovery.current().admission.kind, "held", "late refresh must not publish its captured unheld snapshot");
    assert.deepEqual(await store.db.getAll("SELECT continuity_hold FROM notes_recovery_scope"), [{ continuity_hold: 1 }]);
    stop();
    await recovery.close();
    recovery = await prepareNotesRecovery(store.db, { binding, access: allowed, authority, clock: clock.clock });
    assert.equal(recovery.current().admission.kind, "held");
    assert.equal(recovery.current().projectionContinuity, "unconfirmed");
  } finally { release.resolve(); await writer; stop(); await recovery.close(); await store.cleanup(); }
});

await test("deadline reached during native admission rolls back both durable identity and the only queue", { timeout: 30_000 }, async () => {
  const clock = testClock();
  const store = await createFreshNotesTestStore(binding);
  const authority = {
    inspectAuthority: async () => ownerObservation(clock.clock.now()),
    resolveCommandOutcome: async (): Promise<NoteOutcomeLookup> => ({ kind: "unknown", reason: { code: "notes.recovery-transport-unavailable" } }),
  };
  const recovery = await prepareNotesRecovery(store.db, { binding, access: allowed, authority, clock: clock.clock, storeOrigin: store.storeOrigin });
  let expireAtWrite = false;
  const notes = createNotesClient(store.db, allowed, { recovery: {
    ...recovery,
    current() {
      const value = recovery.current();
      if (expireAtWrite) { expireAtWrite = false; queueMicrotask(() => { clock.advance(100); }); }
      return value;
    },
  } });
  const noteId = randomUUID();
  try {
    await seedProjection(store.db, noteId);
    await notes.saveDraft({ noteId, title: "saved before cutoff", expectedDraftRevision: 0 });
    expireAtWrite = true;
    assert.deepEqual(await notes.submitDraft({ noteId, draftRevision: 1 }), {
      kind: "refused", reason: { code: "notes.command-validity-expired", validUntil: 100 },
    });
    assert.equal(await store.db.getNextCrudTransaction(), null);
    assert.deepEqual(await store.db.getAll("SELECT id FROM receipts"), []);
    assert.equal(available(await notes.read(noteId)).draft?.title, "saved before cutoff");
    assert.equal((await notes.exportDraft(noteId)).kind, "exported");
  } finally { await notes.close(); await recovery.close(); await store.cleanup(); }
});

await test("failed hold persistence keeps native storage owned until explicit close retry makes the hold durable", { timeout: 30_000 }, async () => {
  const clock = testClock();
  const store = await createFreshNotesTestStore(binding);
  let closedOwner = false;
  let accessAllowed = true;
  let accessCleanups = 0;
  const access: NotesAccess = {
    current: () => accessAllowed ? allowed.current() : { kind: "denied" },
    subscribe: () => () => { accessCleanups += 1; },
  };
  const authority = {
    inspectAuthority: async () => ownerObservation(clock.clock.now(), closedOwner),
    resolveCommandOutcome: async (): Promise<NoteOutcomeLookup> => ({
      kind: "unknown", reason: { code: "notes.recovery-transport-unavailable" },
    }),
  };
  let database = store.db;
  let recovery = await prepareNotesRecovery(database, { binding, access, authority, clock: clock.clock, storeOrigin: store.storeOrigin });
  let notes = createNotesClient(database, allowed, { recovery });
  const noteId = randomUUID();
  try {
    await seedProjection(database, noteId);
    await notes.saveDraft({ noteId, title: "D1 before restore notice", expectedDraftRevision: 0 });
    assert.equal((await notes.submitDraft({ noteId, draftRevision: 1 })).kind, "admitted");
    await notes.saveDraft({ noteId, title: "D2 retained during failed hold", expectedDraftRevision: 1 });
    const pending = await pendingOriginal(database);
    await database.execute("PRAGMA query_only = ON");
    closedOwner = true;
    assert.deepEqual(await recovery.refreshAuthority(), {
      kind: "unavailable", reason: { code: "notes.recovery-storage-unavailable" },
    });
    assert.equal(recovery.current().admission.kind, "held");
    assert.deepEqual(await database.getAll("SELECT continuity_hold FROM notes_recovery_scope"), [{ continuity_hold: 0 }]);
    assert.deepEqual((await pendingOriginal(database)).bytes, pending.bytes);
    await notes.close();
    const failedClose = recovery.close();
    assert.equal(recovery.close(), failedClose, "concurrent close shares one attempt");
    await assert.rejects(failedClose, (error: unknown) => error instanceof AggregateError && error.errors.length > 0);
    assert.equal(database.closed, false, "failed recovery close does not release its borrowed native database");
    assert.equal(accessCleanups, 1);
    accessAllowed = false;
    await database.execute("PRAGMA query_only = OFF");
    const retry = recovery.close();
    assert.notEqual(retry, failedClose, "only the explicit caller starts a new close attempt");
    await retry;
    assert.equal(recovery.close(), retry);
    assert.equal(accessCleanups, 1, "successful observer cleanup is not repeated on persistence retry");
    assert.deepEqual(await database.getAll("SELECT continuity_hold FROM notes_recovery_scope"), [{ continuity_hold: 1 }]);
    await database.close();
    database = await openClient(store.filename);
    accessAllowed = true;
    recovery = await prepareNotesRecovery(database, { binding, access, authority, clock: clock.clock });
    notes = createNotesClient(database, allowed, { recovery });
    assert.equal(recovery.current().admission.kind, "held");
    assert.equal(recovery.current().projectionContinuity, "unconfirmed");
    assert.deepEqual((await pendingOriginal(database)).bytes, pending.bytes);
    assert.equal(available(await notes.read(noteId)).draft?.title, "D2 retained during failed hold");
    assert.equal((await notes.exportDraft(noteId)).kind, "exported");
  } finally {
    if (!database.closed) { await database.execute("PRAGMA query_only = OFF"); }
    await notes.close();
    await recovery.close();
    if (!database.closed) { await database.close(); }
    await store.cleanup();
  }
});
