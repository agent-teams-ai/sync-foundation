/** Validated non-secret authority scope; browser/native Hosts own its custody. */
export interface NotesLease {
  readonly actor: "fixture-owner" | "fixture-other";
  readonly target: string;
  readonly expiresAt: number;
}

export function parseNotesLease(
  value: unknown,
  expected: { readonly actor: NotesLease["actor"]; readonly target: string },
): NotesLease | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("actor" in value) ||
    !("target" in value) ||
    !("expiresAt" in value) ||
    value.actor !== expected.actor ||
    value.target !== expected.target ||
    typeof value.expiresAt !== "number" ||
    !Number.isSafeInteger(value.expiresAt) ||
    value.expiresAt < 0
  ) {
    return null;
  }
  return { actor: expected.actor, target: expected.target, expiresAt: value.expiresAt };
}
