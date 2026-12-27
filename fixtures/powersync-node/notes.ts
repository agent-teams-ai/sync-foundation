import { createPowerSyncConnector } from "@agent-teams/sync-foundation/powersync";
import type { PowerSyncBackendConnector } from "@powersync/common";
import type { NotesRecoveryConnectorPass } from "./notes-recovery.composition-contracts.ts";
import { recoveryContractFailure } from "./notes-recovery.failure.ts";
import {
  fetchNotesRecoveryCredentials,
  submitRecordedNoteRename,
} from "./notes-recovery.transport.ts";
import { uploadOptions } from "./notes-data.ts";
import {
  createNoteAuthoritySubmission,
  noteAuthorityHeaders,
} from "./notes-authority.transport.ts";

export * from "./notes-data.ts";
export { createNoteAuthoritySubmission } from "./notes-authority.transport.ts";

export function connector(
  api: string,
  session: string,
  onAccessDenied?: () => void,
): PowerSyncBackendConnector;
export function connector(
  api: string,
  session: () => string | undefined,
  onAccessDenied: () => void,
  pass: NotesRecoveryConnectorPass,
): PowerSyncBackendConnector;
export function connector(
  api: string,
  session: string | (() => string | undefined),
  onAccessDenied?: () => void,
  pass?: NotesRecoveryConnectorPass,
): PowerSyncBackendConnector {
  if (typeof session === "function") {
    if (pass === undefined || onAccessDenied === undefined) {
      throw recoveryContractFailure();
    }
    const capture = () => ({
      session: session(),
      assertCurrent: pass.assertCurrent,
      onAccessDenied,
    });
    return createPowerSyncConnector({
      ...pass.prepared.uploadOptions({
        submitOriginal: (original) => submitRecordedNoteRename(api, original, capture()),
        assertCurrent: pass.assertCurrent,
        ...(pass.selection === undefined ? {} : { selection: pass.selection }),
      }),
      fetchCredentials: () => fetchNotesRecoveryCredentials(api, capture()),
    });
  }
  const headers = noteAuthorityHeaders(session);
  return createPowerSyncConnector({
    ...uploadOptions(createNoteAuthoritySubmission(api, session, onAccessDenied)),
    async fetchCredentials() {
      const response = await fetch(new URL("/credentials", api), { headers });
      if (response.status === 401 || response.status === 403) {
        onAccessDenied?.();
      }
      if (!response.ok) {
        throw new Error("Credentials unavailable");
      }
      const result: unknown = await response.json();
      if (
        typeof result !== "object" ||
        result === null ||
        !("endpoint" in result) ||
        !("token" in result) ||
        typeof result.endpoint !== "string" ||
        typeof result.token !== "string"
      ) {
        throw new Error("Invalid credentials");
      }
      return { endpoint: result.endpoint, token: result.token };
    },
  });
}
