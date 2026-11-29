import assert from "node:assert/strict";
import { chromium } from "playwright";
import type { BrowserContext, Page } from "playwright";
import { press } from "./browser-recovery.test-support.ts";
import type { BrowserGlobal } from "./browser-recovery.test-support.ts";
import { eventually } from "./replication.test-support.ts";

export interface BrowserResources {
  readonly cleanup: (() => Promise<void>)[];
  readonly pageErrors: string[];
}


export async function launch(resources: BrowserResources, profile: string, offline: boolean) {
  const context = await chromium.launchPersistentContext(profile, { headless: true, offline });
  resources.cleanup.push(() => context.close());
  return context;
}

export async function ready(page: Page) {
  await page.waitForFunction(() => "syncFixture" in globalThis);
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.ready);
}

export async function openPage(context: BrowserContext, resources: BrowserResources, url: string) {
  const page = context.pages()[0] ?? await context.newPage();
  page.on("pageerror", (failure) => { resources.pageErrors.push(failure.message); });
  await page.goto(url);
  await ready(page);
  return page;
}

export async function view(page: Page, noteId: string) {
  const result = await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().read(id), noteId);
  assert.equal(result.kind, "available");
  return result.value;
}

export async function saveTitle(page: Page, title: string) {
  await page.getByLabel("Title", { exact: true }).fill(title);
  await press(page, "save-draft");
  assert.ok((await page.locator("#saved-draft").innerText()).startsWith(title + " · draft "));
}

export async function waitProjection(page: Page, noteId: string, revision: number) {
  await eventually(async () => page.evaluate(async (expected) =>
    (await (globalThis as BrowserGlobal).syncFixture.notes()).some((row) =>
      row.id === expected.noteId && row.revision === expected.revision), { noteId, revision }), "observed note revision");
}

export async function waitReceipt(page: Page, requestId: string, status: string) {
  await eventually(async () => page.evaluate(async (expected) =>
    (await (globalThis as BrowserGlobal).syncFixture.receipts()).some((row) =>
      row.id === expected.requestId && row.status === expected.status), { requestId, status }), "native terminal receipt");
}

export async function drained(page: Page) {
  await eventually(async () => page.evaluate(async () =>
    !(await (globalThis as BrowserGlobal).syncFixture.pending())), "native upload queue completion");
}

