import type { Outcome, RenameIntent } from "./notes-command.contracts.ts";

export function noteAuthorityHeaders(session: string) {
  return { Authorization: `Bearer ${session}`, "Content-Type": "application/json" };
}

/** The same legacy owner transport is used by single and routed compositions. */
export function createNoteAuthoritySubmission(
  api: string,
  session: string,
  onAccessDenied?: () => void,
): (intent: RenameIntent) => Promise<Outcome> {
  const headers = noteAuthorityHeaders(session);
  return async (intent) => {
    const response = await fetch(new URL("/rename", api).href, {
      method: "POST",
      headers,
      body: JSON.stringify(intent),
    });
    if (response.status === 401 || response.status === 403) {
      onAccessDenied?.();
    }
    if (!response.ok) {
      throw new Error("Unknown command outcome; retry same request");
    }
    const result: unknown = await response.json();
    if (result !== "committed" && result !== "conflict" && result !== "denied") {
      throw new Error("Invalid receipt");
    }
    return result;
  };
}
