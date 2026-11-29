import assert from "node:assert/strict";
import type { Page } from "playwright";
import type { BrowserFixture } from "./browser-contracts.ts";

export type BrowserGlobal = typeof globalThis & { readonly syncFixture: BrowserFixture };

interface CloseRecoveryScenario {
  readonly page: Page;
  readonly noteId: string;
  readonly authority: { readonly attempts: ReadonlyMap<string, number> };
  readonly completed: string[];
}

export interface QueuedCommand {
  readonly requestId: string;
  readonly bytes: string;
}

export async function press(page: Page, id: string) {
  await page.locator("#" + id).click();
  await page.waitForFunction(() => document.body.getAttribute("aria-busy") !== "true");
}

export async function exported(page: Page, noteId: string) {
  const result = await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().exportDraft(id), noteId);
  assert.equal(result.kind, "exported");
  return result.text;
}

export async function queueBytes(page: Page) {
  return page.evaluate(async () => JSON.stringify(await (globalThis as BrowserGlobal).syncFixture.queuedCommand()));
}

export async function closeRecoveryJourney(scenario: CloseRecoveryScenario, original: QueuedCommand) {
  const page = scenario.page;
  const before = await exported(page, scenario.noteId);
  const failure = await page.evaluate(async (id) => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    const retained = fixture.client();
    fixture.rejectNextClose();
    const first = fixture.close();
    const concurrent = fixture.close();
    const pending = fixture.state().closeState;
    const outcomes = await Promise.allSettled([first, concurrent]);
    const openings = await Promise.allSettled([fixture.openCached("owner"), fixture.open("other", "unused-test-session")]);
    return {
      shared: first === concurrent, pending,
      outcomes: outcomes.map((result) => result.status),
      openingsBlocked: openings.map((result) => result.status === "rejected" && result.reason instanceof Error &&
        result.reason.message === "Close the current scope before opening another"),
      read: await retained.read(id),
      exported: await retained.exportDraft(id),
      save: await retained.saveDraft({ noteId: id, title: "must remain fenced", expectedDraftRevision: 7 }),
    };
  }, scenario.noteId);
  assert.equal(failure.shared, true, "concurrent callers share the single pending close attempt");
  assert.equal(failure.pending, "pending");
  assert.deepEqual(failure.outcomes, ["rejected", "rejected"]);
  assert.deepEqual(failure.openingsBlocked, [true, true], "the unreleased native scope blocks both opening routes");
  assert.deepEqual(failure.read, { kind: "unavailable", reason: { code: "notes.scope-closed" } });
  assert.deepEqual(failure.exported, { kind: "refused", reason: { code: "notes.scope-closed" } });
  assert.deepEqual(failure.save, { kind: "refused", reason: { code: "notes.scope-closed" } });
  const state = await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state());
  assert.equal(state.closeState, "retryable");
  assert.equal(state.error, "browser.close-failed");
  assert.equal(state.account, null);
  assert.equal(state.accessAllowed, false);
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), "");
  assert.equal(await page.locator("#close").innerText(), "Retry closing");
  assert.equal(await page.locator("#close").isEnabled(), true);
  assert.equal(await page.locator("#open-account").isDisabled(), true);
  assert.equal(await page.locator("#open-cached").isDisabled(), true);
  await press(page, "close");
  const released = await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state());
  assert.equal(released.closeState, "idle");
  assert.equal(released.error, null);
  assert.equal(released.account, null);
  assert.ok((await page.locator("#message").innerText()).startsWith("Workspace closed."));
  assert.equal(await page.locator("#open-cached").isEnabled(), true);
  await press(page, "open-cached");
  assert.equal(await exported(page, scenario.noteId), before, "native close retry preserves the committed draft");
  assert.equal(await queueBytes(page), original.bytes, "native close retry preserves the original queued command bytes");
  assert.equal(scenario.authority.attempts.has(original.requestId), false);
  scenario.completed.push("real closing listener rejection, fenced access, explicit UI close retry and retained offline work");
}

