import assert from "node:assert/strict";
import type { BrowserContext, Page } from "playwright";
import { exported, queueBytes } from "./browser-recovery.test-support.ts";

const probeFile = "d7-quota-probe";

async function probeQuota(page: Page) {
  return page.evaluate(async (filename) => {
    const root = await navigator.storage.getDirectory();
    try {
      const file = await root.getFileHandle(filename, { create: true });
      const stream = await file.createWritable();
      try {
        await stream.write(new Uint8Array(2 * 1024 * 1024));
        await stream.close();
        return "unexpected-success";
      } catch (error) {
        await stream.abort().catch(() => {});
        throw error;
      }
    } catch (error) { return error instanceof DOMException ? error.name : String(error); }
  }, probeFile);
}

/** An actual Chromium storage quota refusal, separate from SQLite query_only.
 * This does not claim every SQLite write needs a new page under quota pressure. */
export async function originQuotaJourney(context: BrowserContext, page: Page, noteId: string) {
  const origin = new URL(page.url()).origin;
  const before = await exported(page, noteId);
  const original = await queueBytes(page);
  assert.notEqual(original, "null");
  await page.evaluate(async (filename) => {
    const root = await navigator.storage.getDirectory();
    await root.getFileHandle(filename, { create: true });
  }, probeFile);
  const cdp = await context.newCDPSession(page);
  const usage = await cdp.send("Storage.getUsageAndQuota", { origin });
  const quotaSize = Math.ceil(usage.usage) + 64 * 1024;
  let refusal: string;
  try {
    await cdp.send("Storage.overrideQuotaForOrigin", { origin, quotaSize });
    const constrained = await cdp.send("Storage.getUsageAndQuota", { origin });
    assert.equal(constrained.overrideActive, true);
    assert.equal(constrained.quota, quotaSize);
    refusal = await probeQuota(page);
    assert.equal(refusal, "QuotaExceededError", "a real new OPFS allocation must exceed the imposed quota");
  } finally {
    await cdp.send("Storage.overrideQuotaForOrigin", { origin });
    await cdp.detach();
  }
  assert.equal(await page.evaluate(async (filename) => (await (await navigator.storage.getDirectory()).getFileHandle(filename)).name, probeFile), probeFile);
  assert.equal(await exported(page, noteId), before, "quota refusal preserves the previously durable draft");
  assert.equal(await queueBytes(page), original, "quota refusal preserves admitted command bytes");
  return { usageBefore: usage.usage, imposedQuotaBytes: quotaSize, refusal, probeBytes: 2 * 1024 * 1024 };
}

/** Destructive TEST control only: remove the disposable origin after sealing
 * its Host. An explicit exported copy is the only retained local user input. */
export async function clearDisposableOrigin(context: BrowserContext, page: Page) {
  const origin = new URL(page.url()).origin;
  const cdp = await context.newCDPSession(page);
  try { await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" }); }
  finally { await cdp.detach(); }
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  const erased = await page.evaluate(async (filename) => {
    try { await (await navigator.storage.getDirectory()).getFileHandle(filename); return false; }
    catch (error) { return error instanceof DOMException && error.name === "NotFoundError"; }
  }, probeFile);
  assert.equal(erased, true, "the old origin file no longer exists");
}

/** Read the actual saved export, not a duplicate of the originally typed input. */
export function readExportedTitle(text: string, noteId: string): string {
  const value: unknown = JSON.parse(text);
  assert.ok(typeof value === "object" && value !== null);
  assert.ok("format" in value && "complete" in value && "noteId" in value && "title" in value);
  assert.equal(value.format, "notes-draft-v1");
  assert.equal(value.complete, true);
  assert.equal(value.noteId, noteId);
  assert.ok(typeof value.title === "string", "export must contain a string title");
  return value.title;
}
