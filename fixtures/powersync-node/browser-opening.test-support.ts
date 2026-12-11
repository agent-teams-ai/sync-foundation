import assert from "node:assert/strict";
import type { CommonPowerSyncDatabase } from "@powersync/common";
import type { Page } from "playwright";
import type { BrowserGlobal } from "./browser-recovery.test-support.ts";

/** The creation owner has acquired a real OPFS database before preparation fails. */
export async function failedOpeningCleanup(page: Page, session: string) {
  const result = await page.evaluate(async (credential) => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    const openingFailure = new Error("Opening preparation failed");
    const closingFailure = new Error("One-shot opening rollback close failure");
    let database: CommonPowerSyncDatabase | undefined;
    let closeAttempts = 0;
    let closedEvents = 0;
    let rejected: unknown;
    try {
      await fixture.open("owner", credential, (owned) => {
        database = owned.database;
        database.registerListener({
          closing() { closeAttempts++; },
          closed() { closedEvents++; },
        });
        const unregister = database.registerListener({ closing() {
          unregister();
          throw closingFailure;
        } });
        throw openingFailure;
      });
    } catch (failure) { rejected = failure; }
    function contains(failure: unknown, expected: "opening" | "cleanup"): boolean {
      if (failure === (expected === "opening" ? openingFailure : closingFailure)) { return true; }
      if (failure instanceof AggregateError) {
        const nested: readonly unknown[] = failure.errors;
        if (nested.some((value) => contains(value, expected))) { return true; }
      }
      return failure instanceof Error && failure.cause !== undefined && contains(failure.cause, expected);
    }
    const before = {
      state: fixture.state(), nativeReady: database?.ready, nativeClosed: database?.closed,
      closeAttempts, closedEvents,
      preservesOpening: contains(rejected, "opening"), preservesCleanup: contains(rejected, "cleanup"),
    };
    // Return the concrete ownership counterexample before a broken Host can
    // attempt another opening against its still-live OPFS database.
    if (before.state.closeState !== "retryable") { return { kind: "unowned", before } as const; }
    const openings = await Promise.allSettled([fixture.openCached("owner"), fixture.open("owner", credential)]);
    let clientExposed = false;
    try { fixture.client(); clientExposed = true; } catch { /* The partial scope must stay sealed. */ }
    const first = fixture.close();
    const concurrent = fixture.close();
    const pending = fixture.state().closeState;
    await Promise.all([first, concurrent]);
    const released = { state: fixture.state(), nativeClosed: database?.closed, closeAttempts, closedEvents };
    const creation = { called: false };
    const repeatedCreation = await Promise.allSettled([fixture.open("owner", credential, () => {
      creation.called = true;
      throw new Error("A second creation factory must never be invoked");
    })]);
    await fixture.open("owner", credential);
    const reopened = fixture.state();
    await fixture.close();
    return {
      kind: "released", before, released, reopened, clientExposed, pending, shared: first === concurrent,
      openingsBlocked: openings.map((value) => value.status === "rejected" && value.reason instanceof Error &&
        value.reason.message === "Close the current scope before opening another"),
      repeatedCreationRefused: !creation.called && repeatedCreation.every((value) => value.status === "rejected" &&
        value.reason instanceof Error && value.reason.message === "Creation provenance is only accepted by the first recovery Host opening"),
    } as const;
  }, session);
  assert.equal(result.before.state.closeState, "retryable", "failed opening cleanup must retain native ownership");
  assert.equal(result.before.nativeReady, true);
  assert.equal(result.before.nativeClosed, false);
  assert.equal(result.before.closeAttempts, 1);
  assert.equal(result.before.closedEvents, 0);
  assert.equal(result.before.preservesOpening, true, "the initiating opening failure remains observable");
  assert.equal(result.before.preservesCleanup, true, "the native cleanup failure remains observable");
  assert.equal(result.before.state.account, null);
  assert.equal(result.before.state.accessAllowed, false);
  assert.equal(result.before.state.error, "browser.close-failed");
  assert.equal(result.kind, "released");
  assert.deepEqual(result.openingsBlocked, [true, true]);
  assert.equal(result.clientExposed, false);
  assert.equal(result.shared, true);
  assert.equal(result.pending, "pending");
  assert.equal(result.released.nativeClosed, true, "explicit retry reaches the actual native database close");
  assert.equal(result.released.closeAttempts, 2);
  assert.equal(result.released.closedEvents, 1);
  assert.equal(result.released.state.closeState, "idle");
  assert.equal(result.released.state.error, null);
  assert.equal(result.repeatedCreationRefused, true);
  assert.equal(result.reopened.account, "owner");
  assert.equal(result.reopened.closeState, "idle");
  assert.equal(result.reopened.scopeRecovery?.admission.kind, "held", "ordinary reopening cannot recreate fresh custody");
}
