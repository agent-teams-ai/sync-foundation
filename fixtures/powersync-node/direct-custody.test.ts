import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Pool } from "pg";
import { DirectNotesCustody } from "./notes-direct-custody.ts";
import { startAuthority } from "./authority.ts";
import type { NotesAuthorityTestHandle } from "./authority.composition-contracts.ts";
import type { NoteAuthorityRead } from "./notes-recovery.contracts.ts";
import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";
import { createNotesAuthorityRecovery, submitRecordedNoteRename } from "./notes-recovery.transport.ts";
import { flowEvidence } from "./replication.test-support.ts";

const policy = { maximumCommandValidityMs: 300_000, fullResultGraceMs: 60_000, maximumClockSkewMs: 0, recoveryGraceMs: 60_000 };

async function crashAfterAdmission(context: TestContext, filename: string, original: {
  readonly noteId: string;
  readonly requestId: string;
  readonly owner: Extract<NoteAuthorityRead, { readonly kind: "available" }>;
  readonly expiry: number;
}) {
  // Same specialized IPC/SIGKILL boundary as offline.test.ts; finite process
  // execution alone cannot establish the actual child durability handshake.
  const child = fork(fileURLToPath(new URL("./direct-custody-crash-writer.ts", import.meta.url)),
    [filename, original.noteId, original.requestId, JSON.stringify(original.owner), String(original.expiry)], {
      signal: context.signal, killSignal: "SIGKILL", stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
  const exited = new Promise<string | null>((resolve) => { child.once("exit", (_code, signal) => { resolve(signal); }); });
  try {
    await new Promise<void>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", () => { reject(new Error("Direct writer exited before durable acknowledgement")); });
      child.once("message", (message: unknown) => {
        if (message === "queued") { resolve(); } else { reject(new Error("Unexpected direct writer message")); }
      });
    });
    assert.equal(child.kill("SIGKILL"), true);
    assert.equal(await exited, "SIGKILL");
  } finally {
    if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); }
    await exited;
  }
}

function connection(authority: NotesAuthorityTestHandle, binding: { targetId: string; actorId: string }, assertCurrent: () => void) {
  const request = () => ({ session: authority.session, assertCurrent, onAccessDenied() { throw new Error("Reference access denied"); } });
  return {
    reader: createNotesAuthorityRecovery(authority.api, binding, request),
    submit: (original: Parameters<typeof submitRecordedNoteRename>[1]) => submitRecordedNoteRename(authority.api, original, request()),
  };
}

await test("independent direct SQLite custody survives process loss and reconciles one original at the real owner", { timeout: 120_000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "sync-direct-custody-"));
  const filename = join(root, "direct.sqlite");
  const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:55432/fixture" });
  const binding = { targetId: "direct-custody-" + randomUUID(), actorId: "fixture-owner", noteId: randomUUID() };
  const requestId = randomUUID();
  const options = { recovery: { targetId: binding.targetId, clock: { now: Date.now }, policy } };
  const authority = await startAuthority(pool, "http://unused-direct-reference", randomBytes(32), options);
  const expiry = Date.now() + 300_000;
  const scope = { binding, now: Date.now, assertCurrent: () => { assert.ok(Date.now() < expiry); } };
  let custody: DirectNotesCustody | undefined;
  let restarted: NotesAuthorityTestHandle | undefined;
  try {
    authority.activateFreshTarget();
    await pool.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'before', 1)", [binding.noteId]);
    const online = connection(authority, binding, scope.assertCurrent);
    const owner = await online.reader.inspectAuthority();
    assert.equal(owner.kind, "available");
    await crashAfterAdmission(t, filename, { noteId: binding.noteId, requestId, owner, expiry });
    assert.equal(authority.attempts.size, 0);
    await assert.rejects(() => DirectNotesCustody.open(filename, { ...scope, binding: { ...binding, actorId: "fixture-other" } }, { kind: "existing" }));
    await assert.rejects(() => DirectNotesCustody.open(filename, scope, { kind: "fresh", owner }));
    await assert.rejects(() => DirectNotesCustody.open(join(root, "missing.sqlite"), scope, { kind: "existing" }));

    custody = await DirectNotesCustody.open(filename, scope, { kind: "existing" });
    const pending = custody.pending();
    assert.ok(pending !== null);
    const original = pending.original;
    assert.equal(original.command.requestId, requestId);
    assert.equal(original.command.title, "direct crash original");
    assert.deepEqual(custody.readDraft(), { title: "direct newer draft", revision: 2, baseRevision: 1 });
    assert.deepEqual(custody.admitDraft(1, randomUUID()), original);
    assert.throws(() => custody?.admitDraft(2, randomUUID()), /remains pending/u);
    const unavailable = createNotesAuthorityRecovery("http://127.0.0.1:0", binding,
      () => ({ session: authority.session, assertCurrent: scope.assertCurrent, onAccessDenied() { throw new Error("Unexpected access failure"); } }));
    await assert.rejects(custody.resume(unavailable, online.submit), (failure: unknown) =>
      failure instanceof NotesRecoveryFailure && failure.outcome.kind === "unknown");
    assert.deepEqual(custody.pending(), pending);

    authority.loseNextAcknowledgement();
    await assert.rejects(custody.resume(online.reader, online.submit), (failure: unknown) =>
      failure instanceof NotesRecoveryFailure && failure.outcome.kind === "unknown");
    assert.deepEqual(custody.pending(), pending);
    assert.equal(authority.attempts.get(requestId), 1);
    custody.close();
    custody = await DirectNotesCustody.open(filename, scope, { kind: "existing" });
    await custody.resume(online.reader, online.submit);
    assert.equal(custody.pending(), null);
    assert.equal(custody.receipt(requestId)?.result.status, "committed");
    assert.deepEqual(custody.receipt(requestId)?.original, original);
    assert.deepEqual(custody.readDraft(), { title: "direct newer draft", revision: 2, baseRevision: 1 });
    assert.equal(authority.attempts.get(requestId), 1, "receipt-only reconciliation never resends the owner mutation");
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [binding.noteId])).rows,
      [{ title: "direct crash original", revision: 2 }]);
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = $1", [requestId])).rowCount, 1);

    const next = custody.admitDraft(2, randomUUID());
    await authority.close();
    restarted = await startAuthority(pool, "http://unused-direct-reference", randomBytes(32), options);
    const after = connection(restarted, binding, scope.assertCurrent);
    await assert.rejects(custody.resume(after.reader, after.submit), (failure: unknown) =>
      failure instanceof NotesRecoveryFailure && failure.outcome.kind === "held" &&
      failure.outcome.reason.code === "notes.continuity-unconfirmed");
    assert.deepEqual(custody.pending()?.original, next);
    assert.equal(custody.continuityHeld(), true);
    custody.close();
    custody = await DirectNotesCustody.open(filename, scope, { kind: "existing" });
    assert.equal(custody.continuityHeld(), true, "a process reopen cannot erase the observed continuity restriction");
    assert.deepEqual(custody.pending()?.original, next);
    await assert.rejects(custody.resume(after.reader, after.submit), (failure: unknown) =>
      failure instanceof NotesRecoveryFailure && failure.outcome.kind === "held");
    assert.equal(restarted.attempts.size, 0);
    assert.equal((await pool.query("SELECT request_id FROM command_receipts WHERE request_id = $1", [next.command.requestId])).rowCount, 0);
    assert.deepEqual((await pool.query("SELECT title, revision FROM notes WHERE id = $1", [binding.noteId])).rows,
      [{ title: "direct crash original", revision: 2 }]);
    await flowEvidence(t, "direct-client-custody", {
      processLoss: "SIGKILL after SQLite commit", ownerAttempts: 1, ownerReceipts: 1,
      draftPreserved: true, originalRetainedAfterTransportLoss: true, receiptOnlyReconciliation: true,
      restartedUnknownHeld: true, stickyHoldAfterReopen: true, automaticRebind: false, replicaClient: false,
    });
  } finally {
    custody?.close();
    if (restarted !== undefined) { await restarted.close(); } else { await authority.close(); }
    await pool.end();
    await rm(root, { recursive: true, force: true });
  }
});
