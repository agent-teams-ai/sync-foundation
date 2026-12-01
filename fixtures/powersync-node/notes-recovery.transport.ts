import { NotesRecoveryFailure, recoveryContractFailure } from "./notes-recovery.failure.ts";
import {
  parseNoteAuthorityRead, parseNoteOutcomeLookup, parseNoteRecoveryFailureOutcome, sameRecordedCommand,
} from "./notes-recovery.validation.ts";
import type { CreateNotesAuthorityRecovery, NotesRecoveryRequestScope } from "./notes-recovery.composition-contracts.ts";
import type { NoteAuthorityRead, NoteOutcomeLookup, RecordedNoteRename } from "./notes-recovery.contracts.ts";
import type { Outcome } from "./notes-command.contracts.ts";

function assertRequest(request: NotesRecoveryRequestScope): void {
  try { request.assertCurrent(); }
  catch { throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.scope-closed" } }); }
}

async function requestOwner(api: string, path: string, request: NotesRecoveryRequestScope, body?: unknown) {
  assertRequest(request);
  if (request.session === undefined) {
    throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.credentials-unavailable" } });
  }
  let response: Response;
  try {
    response = await fetch(new URL(path, api), {
      method: body === undefined ? "GET" : "POST", cache: "no-store",
      headers: { Authorization: "Bearer " + request.session, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    assertRequest(request);
    throw new NotesRecoveryFailure({ kind: "unknown", reason: { code: "notes.recovery-transport-unavailable" } });
  }
  assertRequest(request);
  if (response.status === 401 || response.status === 403) {
    request.onAccessDenied();
    throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.access-expired" } });
  }
  if (response.status === 404) { throw recoveryContractFailure(); }
  if (!response.ok && response.status !== 409 && response.status !== 400) {
    throw new NotesRecoveryFailure({ kind: "unknown", reason: { code: "notes.recovery-transport-unavailable" } });
  }
  let result: unknown;
  try { result = await response.json(); } catch { throw recoveryContractFailure(); }
  assertRequest(request);
  return { response, result };
}

function queryFailure(error: unknown): Exclude<NoteAuthorityRead, { readonly kind: "available" }> {
  if (error instanceof NotesRecoveryFailure && (error.outcome.kind === "unknown" || error.outcome.kind === "unavailable")) {
    return error.outcome;
  }
  return { kind: "unavailable", reason: { code: "notes.recovery-contract-unavailable" } };
}

/** Every request captures current credentials/generation; binding never changes. */
export const createNotesAuthorityRecovery: CreateNotesAuthorityRecovery = (api, binding, capture) => ({
  async inspectAuthority(): Promise<NoteAuthorityRead> {
    try {
      const { result } = await requestOwner(api, "/notes/recovery/authority", capture());
      const value = parseNoteAuthorityRead(result);
      if (value.kind === "available" && (value.targetId !== binding.targetId || value.actorId !== binding.actorId)) {
        throw recoveryContractFailure();
      }
      return value;
    } catch (error) { return queryFailure(error); }
  },
  async resolveCommandOutcome(original): Promise<NoteOutcomeLookup> {
    try {
      const { result } = await requestOwner(api, "/notes/recovery/outcome", capture(), original);
      const value = parseNoteOutcomeLookup(result);
      if (value.kind === "settled" && (value.receipt.request.targetId !== binding.targetId ||
          value.receipt.request.actorId !== binding.actorId || !sameRecordedCommand(value.receipt.original, original))) {
        throw recoveryContractFailure();
      }
      if (value.kind === "not-seen" && (original.format !== "bounded-v2" ||
          value.incarnation !== original.command.recovery.incarnation)) { throw recoveryContractFailure(); }
      if (value.kind === "expired" && (original.format !== "bounded-v2" ||
          value.validUntil !== original.command.recovery.validUntil)) { throw recoveryContractFailure(); }
      return value;
    } catch (error) { return queryFailure(error); }
  },
});

/** Existing rename wire result; owner metadata is resolved before full receipt completion. */
export async function submitRecordedNoteRename(
  api: string, original: RecordedNoteRename, request: NotesRecoveryRequestScope,
): Promise<Outcome> {
  const { response, result } = await requestOwner(api, "/rename", request, original.command);
  if (!response.ok) { throw new NotesRecoveryFailure(parseNoteRecoveryFailureOutcome(result)); }
  if (result !== "committed" && result !== "conflict" && result !== "denied") { throw recoveryContractFailure(); }
  return result;
}

export async function fetchNotesRecoveryCredentials(api: string, request: NotesRecoveryRequestScope) {
  const { response, result } = await requestOwner(api, "/credentials", request);
  if (!response.ok || typeof result !== "object" || result === null ||
      !("endpoint" in result) || !("token" in result) ||
      typeof result.endpoint !== "string" || typeof result.token !== "string") {
    throw recoveryContractFailure();
  }
  return { endpoint: result.endpoint, token: result.token };
}
