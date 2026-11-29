import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";
import type { NoteCommandWindow, NotesRecoveryTestPolicy } from "./notes-recovery.contracts.ts";

function invalidWindow(): never {
  throw new NotesRecoveryFailure({ kind: "refused", reason: { code: "notes.invalid-command-window" } });
}

export function checkedNow(now: () => number): number {
  const value = now();
  if (!Number.isSafeInteger(value) || value < 0) { return invalidWindow(); }
  return value;
}

function checkedAdd(left: number, right: number): number {
  const sum = left + right;
  if (!Number.isSafeInteger(left) || left < 0 || !Number.isSafeInteger(right) || right < 0 ||
      !Number.isSafeInteger(sum)) { return invalidWindow(); }
  return sum;
}

export function validateRecoveryPolicy(policy: NotesRecoveryTestPolicy): void {
  const values = [policy.maximumCommandValidityMs, policy.fullResultGraceMs,
    policy.maximumClockSkewMs, policy.recoveryGraceMs];
  if (values.some((value) => !Number.isSafeInteger(value) || value < 0) ||
      policy.maximumCommandValidityMs === 0) { invalidWindow(); }
}

export function retentionFor(validUntil: number, policy: NotesRecoveryTestPolicy) {
  validateRecoveryPolicy(policy);
  const resultExpiresAt = checkedAdd(validUntil, policy.fullResultGraceMs);
  const reuseDetectionExpiresAt = Math.max(resultExpiresAt,
    checkedAdd(checkedAdd(validUntil, policy.maximumClockSkewMs), policy.recoveryGraceMs));
  return { resultExpiresAt, reuseDetectionExpiresAt };
}

export function advertisedWindow(incarnation: string, now: number, policy: NotesRecoveryTestPolicy): NoteCommandWindow {
  validateRecoveryPolicy(policy);
  const validUntil = checkedAdd(now, policy.maximumCommandValidityMs);
  retentionFor(validUntil, policy);
  return { incarnation, validUntil };
}
