import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { absentAuthorityOutcome, admitAuthorityEffect } from "./authority-recovery.ts";
import type { AuthorityCommandScope, AuthorityReceiptTiming, AuthorityRecovery } from "./authority-recovery.ts";
import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";
import type { NotesAuthorityCollection } from "./authority.composition-contracts.ts";
import type { Outcome, RenameIntent } from "./notes-command.contracts.ts";
import type { NoteOutcomeLookup, NoteRetainedOutcome, RecordedNoteRename } from "./notes-recovery.contracts.ts";

interface ReceiptRow {
  readonly target_id: unknown;
  readonly command_format: unknown;
  readonly fingerprint: unknown;
  readonly status: unknown;
  readonly incarnation: unknown;
  readonly valid_until: unknown;
  readonly result_expires_at: unknown;
  readonly reuse_expires_at: unknown;
}

interface RenameSettlement {
  readonly status: Outcome;
  readonly fresh: boolean;
}

export async function initializeAuthorityReceipts(pool: Pool): Promise<void> {
  // The historical fixture's only Target/encoding are known constants. No
  // migration invents a legacy deadline, incarnation or retention guarantee.
  await pool.query(`ALTER TABLE command_receipts
    ADD COLUMN IF NOT EXISTS target_id text NOT NULL DEFAULT 'sync-reference-target',
    ADD COLUMN IF NOT EXISTS command_format text NOT NULL DEFAULT 'legacy',
    ADD COLUMN IF NOT EXISTS incarnation text,
    ADD COLUMN IF NOT EXISTS valid_until bigint,
    ADD COLUMN IF NOT EXISTS result_expires_at bigint,
    ADD COLUMN IF NOT EXISTS reuse_expires_at bigint`);
  await pool.query(`CREATE INDEX IF NOT EXISTS command_receipts_result_expiry
    ON command_receipts (target_id, result_expires_at) WHERE result_expires_at IS NOT NULL`);
  await pool.query(`CREATE INDEX IF NOT EXISTS command_receipts_guard_expiry
    ON command_receipts (target_id, reuse_expires_at) WHERE reuse_expires_at IS NOT NULL`);
}

function storageFailure(): never {
  throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.recovery-storage-unavailable" } });
}

function storedInstant(value: unknown): number {
  const number = typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value;
  if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 0) { return storageFailure(); }
  return number;
}

function storedStatus(value: unknown): Outcome {
  if (value === "committed" || value === "conflict" || value === "denied") { return value; }
  return storageFailure();
}

function fingerprint(original: RecordedNoteRename): string {
  // The legacy canonicalizer remains byte-compatible with the original owner.
  // Bounded v2 adds the canonical recovery record, including the exact deadline.
  return createHash("sha256").update(JSON.stringify(original.command)).digest("hex");
}

async function readReceipt(reader: Pool | PoolClient, actor: string, requestId: string): Promise<ReceiptRow | null> {
  return (await reader.query<ReceiptRow>(
    `SELECT target_id, command_format, fingerprint, status, incarnation,
      valid_until, result_expires_at, reuse_expires_at
      FROM command_receipts WHERE actor = $1 AND request_id = $2`, [actor, requestId])).rows[0] ?? null;
}

function retainedHorizon(row: ReceiptRow, original: RecordedNoteRename): NoteRetainedOutcome["retention"] {
  if (original.format === "legacy") {
    if (row.incarnation !== null || row.valid_until !== null ||
        row.result_expires_at !== null || row.reuse_expires_at !== null) { return storageFailure(); }
    return { kind: "legacy-unqualified" };
  }
  const validUntil = storedInstant(row.valid_until);
  const resultExpiresAt = storedInstant(row.result_expires_at);
  const reuseDetectionExpiresAt = storedInstant(row.reuse_expires_at);
  if (row.incarnation !== original.command.recovery.incarnation || validUntil !== original.command.recovery.validUntil ||
      resultExpiresAt < validUntil || reuseDetectionExpiresAt < resultExpiresAt) { return storageFailure(); }
  return { kind: "bounded", resultExpiresAt, reuseDetectionExpiresAt };
}

function retainedOutcome(row: ReceiptRow, scope: AuthorityCommandScope, original: RecordedNoteRename): NoteOutcomeLookup {
  if (row.target_id !== scope.targetId || row.command_format !== original.format || row.fingerprint !== fingerprint(original)) {
    return { kind: "refused", reason: { code: "notes.request-fingerprint-conflict" } };
  }
  const retention = retainedHorizon(row, original);
  if (retention.kind === "bounded") {
    if (scope.recovery === null) {
      return { kind: "unavailable", reason: { code: "notes.recovery-contract-unavailable" } };
    }
    if (row.status === null || scope.recovery.now() >= retention.resultExpiresAt) {
      return { kind: "expired", basis: "retained-reuse-guard", validUntil: storedInstant(row.valid_until) };
    }
  }
  const status = storedStatus(row.status);
  const result: NoteRetainedOutcome["result"] = status === "committed"
    ? { status, acceptedRevision: original.command.expectedRevision + 1 } : { status };
  return { kind: "settled", receipt: {
    request: { targetId: scope.targetId, actorId: scope.actor, descriptor: "notes.rename.v1", requestId: original.command.requestId },
    original, result, retention,
  } };
}

export async function resolveAuthorityOutcome(
  pool: Pool, scope: AuthorityCommandScope, original: RecordedNoteRename,
): Promise<NoteOutcomeLookup> {
  scope.assertAccess();
  const row = await readReceipt(pool, scope.actor, original.command.requestId);
  scope.assertAccess();
  if (row !== null) { return retainedOutcome(row, scope, original); }
  if (scope.recovery === null) {
    return { kind: "unavailable", reason: { code: "notes.recovery-contract-unavailable" } };
  }
  return absentAuthorityOutcome(scope.recovery, original);
}

function terminalStatus(outcome: NoteOutcomeLookup): Outcome {
  if (outcome.kind === "settled") { return outcome.receipt.result.status; }
  if (outcome.kind === "expired") {
    throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.original-result-expired" } });
  }
  if (outcome.kind === "unavailable" || outcome.kind === "refused" || outcome.kind === "unknown") {
    throw new NotesRecoveryFailure(outcome);
  }
  throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.continuity-unconfirmed" } });
}

async function reserveReceipt(
  client: PoolClient, scope: AuthorityCommandScope, original: RecordedNoteRename, timing: AuthorityReceiptTiming | null,
): Promise<boolean> {
  const result = await client.query(
    `INSERT INTO command_receipts
      (actor, request_id, fingerprint, target_id, command_format, incarnation, valid_until, result_expires_at, reuse_expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING request_id`,
    [scope.actor, original.command.requestId, fingerprint(original), scope.targetId, original.format,
      timing?.incarnation ?? null, timing?.validUntil ?? null, timing?.resultExpiresAt ?? null, timing?.reuseDetectionExpiresAt ?? null]);
  return result.rowCount === 1;
}

async function mutateNote(client: PoolClient, actor: string, command: RenameIntent): Promise<Outcome> {
  const changed = await client.query(
    "UPDATE notes SET title = $1, revision = revision + 1 WHERE id = $2 AND owner_id = $3 AND revision = $4",
    [command.title, command.noteId, actor, command.expectedRevision]);
  const owned = await client.query("SELECT id FROM notes WHERE id = $1 AND owner_id = $2", [command.noteId, actor]);
  return changed.rowCount === 1 ? "committed" : owned.rowCount === 1 ? "conflict" : "denied";
}

async function renameTransaction(client: PoolClient, scope: AuthorityCommandScope, original: RecordedNoteRename): Promise<RenameSettlement> {
  scope.assertAccess();
  const prior = await readReceipt(client, scope.actor, original.command.requestId);
  scope.assertAccess();
  if (prior !== null) { return { status: terminalStatus(retainedOutcome(prior, scope, original)), fresh: false }; }
  const timing = admitAuthorityEffect(scope, original);
  const reserved = await reserveReceipt(client, scope, original, timing);
  scope.assertAccess();
  if (!reserved) {
    const concurrent = await readReceipt(client, scope.actor, original.command.requestId);
    scope.assertAccess();
    if (concurrent === null) { return storageFailure(); }
    return { status: terminalStatus(retainedOutcome(concurrent, scope, original)), fresh: false };
  }
  admitAuthorityEffect(scope, original);
  const status = await mutateNote(client, scope.actor, original.command);
  admitAuthorityEffect(scope, original);
  await client.query("UPDATE command_receipts SET status = $1 WHERE actor = $2 AND request_id = $3",
    [status, scope.actor, original.command.requestId]);
  admitAuthorityEffect(scope, original);
  return { status, fresh: true };
}

/** The original Notes owner still commits its domain mutation and receipt atomically. */
export async function renameAtAuthority(pool: Pool, scope: AuthorityCommandScope, original: RecordedNoteRename): Promise<Outcome> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await renameTransaction(client, scope, original);
    scope.assertAccess();
    if (result.fresh) { admitAuthorityEffect(scope, original); }
    await client.query("COMMIT");
    return result.status;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function collectAuthorityReceipts(pool: Pool, recovery: AuthorityRecovery): Promise<NotesAuthorityCollection> {
  const now = recovery.now();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const compacted = await client.query(
      "UPDATE command_receipts SET status = NULL WHERE target_id = $1 AND result_expires_at <= $2 AND status IS NOT NULL",
      [recovery.targetId, now]);
    const removed = await client.query(
      "DELETE FROM command_receipts WHERE target_id = $1 AND reuse_expires_at <= $2", [recovery.targetId, now]);
    await client.query("COMMIT");
    return { compacted: compacted.rowCount ?? 0, removed: removed.rowCount ?? 0 };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
