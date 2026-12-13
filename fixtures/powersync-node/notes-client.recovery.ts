import { recoveryContractFailure } from "./notes-recovery.failure.ts";
import { assertReceiptBinding, parseRecoveryJson, readRecoveryRow, storedRecoveryLookup } from "./notes-recovery.local.ts";
import { noteLookupFailure } from "./notes-recovery.lookup.ts";
import { parseRecordedNoteRename, recoveryString } from "./notes-recovery.validation.ts";
import type { NotesReader, SubmissionRecord } from "./notes-client.storage.ts";
import type { NoteRecoveryView, NotesRecoveryFeature, NotesScopeRecoveryView, RecordedNoteRename } from "./notes-recovery.contracts.ts";
import type { NoteRead } from "./notes-client.contracts.ts";

function commandDispatch(original: RecordedNoteRename, scope: NotesScopeRecoveryView,
  outcome: NoteRecoveryView["outcome"]): NoteRecoveryView["dispatch"] {
  if (outcome.kind === "settled") { return { kind: "receipt-only", source: "local-durable-receipt" }; }
  if (outcome.kind === "expired") { return { kind: "held", reason: { code: "notes.original-result-expired" } }; }
  if (outcome.kind === "refused" || outcome.kind === "unavailable" || outcome.kind === "unknown") {
    return { kind: "held", reason: outcome.reason };
  }
  if (original.format === "legacy") { return { kind: "held", reason: { code: "notes.legacy-command-unqualified" } }; }
  if (original.command.recovery.validUntil <= scope.evaluatedAt) {
    return { kind: "held", reason: { code: "notes.command-validity-expired", validUntil: original.command.recovery.validUntil } };
  }
  if (scope.admission.kind === "held") { return { kind: "held", reason: scope.admission.reason }; }
  if (scope.admission.window.incarnation !== original.command.recovery.incarnation) {
    return { kind: "held", reason: { code: "notes.continuity-unconfirmed" } };
  }
  return { kind: "original-command-eligible" };
}

interface RecoveryRead {
  readonly scope: NotesScopeRecoveryView;
  readonly recoveryOnlyBinding: NotesRecoveryFeature["recoveryOnlyBinding"];
}

async function displayOutcome(
  reader: NotesReader, original: RecordedNoteRename, submission: SubmissionRecord, input: RecoveryRead,
): Promise<NoteRecoveryView["outcome"]> {
  const { scope, recoveryOnlyBinding } = input;
  try {
    const outcome = await storedRecoveryLookup(reader, submission.requestId) ?? { kind: "not-checked" as const };
    if (outcome.kind !== "settled") { return outcome; }
    if (scope.admission.kind === "held" && (scope.admission.reason.code === "notes.recovery-contract-unavailable" ||
        scope.admission.reason.code === "notes.recovery-storage-unavailable")) {
      return { kind: "unavailable", reason: scope.admission.reason };
    }
    const custody = await reader.getOptional<{ target_id: unknown; actor_id: unknown }>(
      "SELECT target_id, actor_id FROM notes_recovery_scope WHERE id = 'scope'");
    // Missing continuity custody does not establish a fresh scope. Only the
    // explicit held restore profile may use its independently fixed binding
    // to display a matching positive receipt.
    const binding = recoveryOnlyBinding ?? (custody === null ? undefined : {
      targetId: recoveryString(custody.target_id), actorId: recoveryString(custody.actor_id),
    });
    if (binding === undefined) { throw recoveryContractFailure(); }
    assertReceiptBinding(outcome.receipt, original, binding);
    if (outcome.receipt.result.status !== submission.state) { throw recoveryContractFailure(); }
    return outcome;
  } catch (error) { return noteLookupFailure(error); }
}

/** Recovery facts are derived from the existing receipt/admission custody. */
export async function noteCommandRecovery(
  reader: NotesReader, noteId: string, submission: SubmissionRecord,
  input: RecoveryRead, pending: boolean,
): Promise<NoteRecoveryView> {
  const { scope } = input;
  const row = await readRecoveryRow(reader, submission.requestId);
  const original: RecordedNoteRename = row !== null && row.recovery_command !== null
    ? parseRecordedNoteRename(parseRecoveryJson(row.recovery_command))
    : { format: "legacy", command: { requestId: submission.requestId, noteId,
      expectedRevision: submission.expectedRevision, title: submission.title } };
  if (original.command.requestId !== submission.requestId || original.command.noteId !== noteId ||
      original.command.title !== submission.title || original.command.expectedRevision !== submission.expectedRevision) {
    throw recoveryContractFailure();
  }
  const outcome = await displayOutcome(reader, original, submission, input);
  const dispatch = commandDispatch(original, scope, outcome);
  return {
    requestId: submission.requestId,
    commandValidity: original.format === "legacy" ? { kind: "legacy-unqualified" }
      : { kind: "bounded", validUntil: original.command.recovery.validUntil },
    outcome, dispatch,
    actions: pending && dispatch.kind !== "held"
      ? ["check-original-outcome", "resume-original-submission"] : ["check-original-outcome"],
  };
}

/** Restrict an already read snapshot at dispatch; this never adds an action. */
export function fenceNoteRecovery(value: NoteRead, scope: NotesScopeRecoveryView | undefined): NoteRead {
  if (value.kind !== "available" || scope === undefined) { return value; }
  const prior = value.value;
  let command = prior.commandRecovery;
  if (command !== null && command.dispatch.kind === "original-command-eligible") {
    const expired = command.commandValidity.kind === "bounded" && command.commandValidity.validUntil <= scope.evaluatedAt;
    const reason = expired && command.commandValidity.kind === "bounded"
      ? { code: "notes.command-validity-expired" as const, validUntil: command.commandValidity.validUntil }
      : scope.admission.kind === "held" ? scope.admission.reason : null;
    if (reason !== null) { command = { ...command, dispatch: { kind: "held", reason }, actions: ["check-original-outcome"] }; }
  }
  const restriction = scope.admission.kind === "held" ? scope.admission.reason
    : command?.dispatch.kind === "held" ? command.dispatch.reason : null;
  return { kind: "available", value: {
    ...prior, scopeRecovery: scope, commandRecovery: command,
    reason: restriction ?? prior.reason,
    submission: prior.submission !== null && scope.projectionContinuity === "unconfirmed"
      ? { ...prior.submission, observation: "not-observed" } : prior.submission,
    actions: restriction === null ? prior.actions : prior.actions.filter((action) => action !== "submit" && action !== "review-conflict"),
  } };
}
