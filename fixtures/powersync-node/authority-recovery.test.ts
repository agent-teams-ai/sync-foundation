import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthorityRecovery, inspectAuthorityRecovery } from "./authority-recovery.ts";
import { NotesRecoveryFailure } from "./notes-recovery.failure.ts";
import type { NotesRecoveryTestPolicy } from "./notes-recovery.contracts.ts";

await test("the actual owner rejects invalid policy and each overflowing retention horizon before admission", () => {
  const maximum = Number.MAX_SAFE_INTEGER;
  const cases: readonly { readonly name: string; readonly now: number; readonly policy: NotesRecoveryTestPolicy }[] = [
    { name: "zero command validity", now: 90,
      policy: { maximumCommandValidityMs: 0, fullResultGraceMs: 10, maximumClockSkewMs: 2, recoveryGraceMs: 10 } },
    { name: "D overflow", now: maximum - 5,
      policy: { maximumCommandValidityMs: 10, fullResultGraceMs: 0, maximumClockSkewMs: 0, recoveryGraceMs: 0 } },
    { name: "R overflow with a valid D", now: maximum - 20,
      policy: { maximumCommandValidityMs: 10, fullResultGraceMs: 11, maximumClockSkewMs: 0, recoveryGraceMs: 0 } },
    { name: "G overflow with valid D and R", now: maximum - 20,
      policy: { maximumCommandValidityMs: 10, fullResultGraceMs: 0, maximumClockSkewMs: 6, recoveryGraceMs: 6 } },
  ];
  for (const value of cases) {
    assert.throws(() => createAuthorityRecovery({
      targetId: "policy-boundary-target", clock: { now: () => value.now }, policy: value.policy,
    }), (error: unknown) => error instanceof NotesRecoveryFailure && error.outcome.kind === "refused" &&
      error.outcome.reason.code === "notes.invalid-command-window", value.name);
  }

  // The exact safe boundary remains supported; refusal must not be an arbitrary
  // prohibition of large instants or of zero retention grace.
  const owner = createAuthorityRecovery({ targetId: "policy-boundary-target",
    clock: { now: () => maximum - 10 },
    policy: { maximumCommandValidityMs: 10, fullResultGraceMs: 0, maximumClockSkewMs: 0, recoveryGraceMs: 0 },
  });
  assert.ok(owner !== null);
  const closed = inspectAuthorityRecovery(owner, "fixture-owner");
  assert.equal(closed.kind, "available");
  assert.equal(closed.admission.kind, "closed");
  owner.activateFreshTarget();
  const open = inspectAuthorityRecovery(owner, "fixture-owner");
  assert.equal(open.kind, "available");
  assert.equal(open.admission.kind, "open");
  assert.equal(open.admission.window.validUntil, maximum);
  owner.close();
});
