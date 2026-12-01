import { recoveryContractFailure } from "./notes-recovery.failure.ts";
import type { NoteRecoveryFailureOutcome } from "./notes-recovery.failure.ts";
import type { RenameIntent } from "./notes-command.contracts.ts";
import type {
  NoteAuthorityRead, NoteCommandWindow, NoteOutcomeLookup, NoteRecoveryHoldReason,
  NoteRecoveryUnavailableReason, NoteResumeRefusalReason, NoteRetainedOutcome, RecordedNoteRename,
} from "./notes-recovery.contracts.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function recoveryRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) { throw recoveryContractFailure(); }
  return value;
}

export function recoveryString(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024) { throw recoveryContractFailure(); }
  return value;
}

export function recoveryInstant(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) { throw recoveryContractFailure(); }
  return value;
}

function commandId(value: unknown): string {
  const text = recoveryString(value);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(text)) {
    throw recoveryContractFailure();
  }
  return text;
}

export function parseNoteCommand(value: unknown): RenameIntent {
  const input = recoveryRecord(value);
  const expectedRevision = recoveryInstant(input.expectedRevision);
  if (expectedRevision < 1 || expectedRevision >= Number.MAX_SAFE_INTEGER ||
      typeof input.title !== "string" || input.title.length > 256) { throw recoveryContractFailure(); }
  return { requestId: commandId(input.requestId), noteId: commandId(input.noteId),
    expectedRevision, title: input.title };
}

export function parseNoteCommandWindow(value: unknown): NoteCommandWindow {
  const input = recoveryRecord(value);
  return { incarnation: recoveryString(input.incarnation), validUntil: recoveryInstant(input.validUntil) };
}

export function parseRecordedNoteRename(value: unknown): RecordedNoteRename {
  const input = recoveryRecord(value);
  const source = recoveryRecord(input.command);
  const command = parseNoteCommand(source);
  if (input.format === "legacy" && !("recovery" in source)) { return { format: "legacy", command }; }
  if (input.format === "bounded-v2") {
    return { format: "bounded-v2", command: { ...command, recovery: parseNoteCommandWindow(source.recovery) } };
  }
  throw recoveryContractFailure();
}

/** Public native payload boundary; never rewrites the engine's original entry. */
export function decodeNotesCommand(requestId: string, payload: unknown): RecordedNoteRename {
  const input = recoveryRecord(payload);
  const command = { requestId, noteId: input.note_id, expectedRevision: input.expected_revision, title: input.title };
  if (input.schema_version === 2) {
    return parseRecordedNoteRename({ format: "bounded-v2", command: { ...command,
      recovery: { incarnation: input.recovery_incarnation, validUntil: input.valid_until } } });
  }
  if (input.schema_version === undefined || input.schema_version === null || input.schema_version === 1) {
    return parseRecordedNoteRename({ format: "legacy", command });
  }
  throw recoveryContractFailure();
}

export function sameRecordedCommand(left: RecordedNoteRename, right: RecordedNoteRename): boolean {
  return JSON.stringify(parseRecordedNoteRename(left)) === JSON.stringify(parseRecordedNoteRename(right));
}

function retainedResult(value: unknown, original: RecordedNoteRename): NoteRetainedOutcome["result"] {
  const result = recoveryRecord(value);
  if (result.status === "committed") {
    const acceptedRevision = recoveryInstant(result.acceptedRevision);
    if (acceptedRevision !== original.command.expectedRevision + 1) { throw recoveryContractFailure(); }
    return { status: "committed", acceptedRevision };
  }
  if (result.status === "conflict" || result.status === "denied") { return { status: result.status }; }
  throw recoveryContractFailure();
}

function retainedHorizon(value: unknown, original: RecordedNoteRename): NoteRetainedOutcome["retention"] {
  const horizon = recoveryRecord(value);
  if (horizon.kind === "legacy-unqualified" && original.format === "legacy") { return { kind: horizon.kind }; }
  if (horizon.kind !== "bounded" || original.format !== "bounded-v2") { throw recoveryContractFailure(); }
  const resultExpiresAt = recoveryInstant(horizon.resultExpiresAt);
  const reuseDetectionExpiresAt = recoveryInstant(horizon.reuseDetectionExpiresAt);
  if (resultExpiresAt < original.command.recovery.validUntil || reuseDetectionExpiresAt < resultExpiresAt) {
    throw recoveryContractFailure();
  }
  return { kind: "bounded", resultExpiresAt, reuseDetectionExpiresAt };
}

export function parseRetainedNoteOutcome(value: unknown): NoteRetainedOutcome {
  const input = recoveryRecord(value);
  const request = recoveryRecord(input.request);
  const original = parseRecordedNoteRename(input.original);
  if (request.descriptor !== "notes.rename.v1" || request.requestId !== original.command.requestId) {
    throw recoveryContractFailure();
  }
  return {
    request: { targetId: recoveryString(request.targetId), actorId: recoveryString(request.actorId),
      descriptor: "notes.rename.v1", requestId: original.command.requestId },
    original, result: retainedResult(input.result, original), retention: retainedHorizon(input.retention, original),
  };
}

function unavailableReason(value: unknown): NoteRecoveryUnavailableReason {
  const reason = recoveryRecord(value);
  switch (reason.code) {
    case "notes.recovery-storage-unavailable": case "notes.recovery-contract-unavailable":
    case "notes.credentials-unavailable": case "notes.access-expired": case "notes.scope-closed":
      return { code: reason.code };
    default: throw recoveryContractFailure();
  }
}

function refusalReason(value: unknown): NoteResumeRefusalReason {
  const reason = recoveryRecord(value);
  switch (reason.code) {
    case "notes.request-fingerprint-conflict": case "notes.invalid-command-window":
    case "notes.recovery-selection-changed": case "notes.recovery-not-head": case "notes.recovery-busy":
      return { code: reason.code };
    default: throw recoveryContractFailure();
  }
}

function holdReason(value: unknown): NoteRecoveryHoldReason {
  const reason = recoveryRecord(value);
  switch (reason.code) {
    case "notes.continuity-unconfirmed": case "notes.legacy-command-unqualified": case "notes.original-result-expired":
      return { code: reason.code };
    case "notes.command-validity-expired": return { code: reason.code, validUntil: recoveryInstant(reason.validUntil) };
    default: throw recoveryContractFailure();
  }
}

export function parseNoteRecoveryFailureOutcome(value: unknown): NoteRecoveryFailureOutcome {
  const input = recoveryRecord(value);
  switch (input.kind) {
    case "held": return { kind: "held", reason: holdReason(input.reason) };
    case "unavailable": return { kind: "unavailable", reason: unavailableReason(input.reason) };
    case "refused": return { kind: "refused", reason: refusalReason(input.reason) };
    case "unknown": {
      const reason = recoveryRecord(input.reason);
      if (reason.code !== "notes.recovery-transport-unavailable") { throw recoveryContractFailure(); }
      return { kind: "unknown", reason: { code: reason.code } };
    }
    default: throw recoveryContractFailure();
  }
}

export function parseNoteAuthorityRead(value: unknown): NoteAuthorityRead {
  const input = recoveryRecord(value);
  if (input.kind !== "available") {
    const failure = parseNoteRecoveryFailureOutcome(value);
    if (failure.kind === "unknown" || failure.kind === "unavailable") { return failure; }
    throw recoveryContractFailure();
  }
  const targetId = recoveryString(input.targetId);
  const actorId = recoveryString(input.actorId);
  const incarnation = recoveryString(input.incarnation);
  const checkedAt = recoveryInstant(input.checkedAt);
  const admission = recoveryRecord(input.admission);
  if (admission.kind === "closed" && admission.reason === "continuity-unconfirmed") {
    return { kind: "available", targetId, actorId, incarnation, checkedAt,
      admission: { kind: "closed", reason: "continuity-unconfirmed" } };
  }
  if (admission.kind !== "open") { throw recoveryContractFailure(); }
  const window = parseNoteCommandWindow(admission.window);
  if (window.incarnation !== incarnation || window.validUntil <= checkedAt) { throw recoveryContractFailure(); }
  return { kind: "available", targetId, actorId, incarnation, checkedAt, admission: { kind: "open", window } };
}

export function parseNoteOutcomeLookup(value: unknown): NoteOutcomeLookup {
  const input = recoveryRecord(value);
  switch (input.kind) {
    case "settled": return { kind: "settled", receipt: parseRetainedNoteOutcome(input.receipt) };
    case "expired":
      if (input.basis !== "retained-reuse-guard" && input.basis !== "history-no-longer-covered") { throw recoveryContractFailure(); }
      return { kind: "expired", basis: input.basis, validUntil: recoveryInstant(input.validUntil) };
    case "not-seen": {
      const checkedAt = recoveryInstant(input.checkedAt);
      const coverageThrough = recoveryInstant(input.coverageThrough);
      if (coverageThrough < checkedAt) { throw recoveryContractFailure(); }
      return { kind: "not-seen", incarnation: recoveryString(input.incarnation), checkedAt, coverageThrough };
    }
    case "continuity-unconfirmed":
      if (input.cause !== "authority-restarted" && input.cause !== "admission-closed" && input.cause !== "legacy-command-unqualified") {
        throw recoveryContractFailure();
      }
      return { kind: "continuity-unconfirmed", cause: input.cause };
    default: {
      const failure = parseNoteRecoveryFailureOutcome(value);
      if (failure.kind === "unknown" || failure.kind === "unavailable") { return failure; }
      if (failure.kind === "refused" && failure.reason.code !== "notes.recovery-not-head" && failure.reason.code !== "notes.recovery-busy") {
        return { kind: "refused", reason: failure.reason };
      }
      throw recoveryContractFailure();
    }
  }
}
