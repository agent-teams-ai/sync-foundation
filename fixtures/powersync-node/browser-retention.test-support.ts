import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { Pool } from "pg";
import { chromium } from "playwright";
import type { BrowserContext, Page, Route } from "playwright";
import { startAuthority } from "./authority.ts";
import type { NotesAuthorityTestHandle } from "./authority.composition-contracts.ts";
import { buildBrowserReference, serveBrowserReference } from "./browser-build.ts";
import { failedOpeningCleanup } from "./browser-opening.test-support.ts";
import { exported, press, queueBytes } from "./browser-recovery.test-support.ts";
import type { BrowserGlobal } from "./browser-recovery.test-support.ts";
import { createPgRestoreFixture } from "./pg-restore.test-support.ts";

const inertEndpoint = "http://127.0.0.1:9";
const validity = 30 * 60_000;

interface Resources {
  readonly cleanup: (() => Promise<void>)[];
  readonly pageErrors: string[];
}

interface CreatedBrowser {
  readonly profile: string;
  readonly context: BrowserContext;
  readonly page: Page;
  readonly requests: string[];
  readonly firstOpen: (session: string) => Promise<void>;
}

async function pageReady(context: BrowserContext, resources: Resources, url: string) {
  const page = context.pages()[0] ?? await context.newPage();
  page.on("pageerror", (failure) => { resources.pageErrors.push(failure.message); });
  await page.goto(url);
  await page.waitForFunction(() => "syncFixture" in globalThis);
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.ready);
  return page;
}

async function contextFor(resources: Resources, profile: string, offline: boolean) {
  const context = await chromium.launchPersistentContext(profile, { headless: true, offline });
  resources.cleanup.push(() => context.close());
  const requests: string[] = [];
  context.on("request", (request) => { requests.push(request.url()); });
  return { context, requests };
}

/** Only this helper owns creation of the genuinely new profile and first open. */
async function createdBrowser(resources: Resources, directory: string, url: string): Promise<CreatedBrowser> {
  const profile = await mkdtemp(join(directory, "new-profile-"));
  const { context, requests } = await contextFor(resources, profile, false);
  const page = await pageReady(context, resources, url);
  let firstOpening = true;
  return { profile, context, requests, page, async firstOpen(session) {
    if (!firstOpening) { throw new Error("The creator already consumed this profile's first opening"); }
    firstOpening = false;
    // One evaluation, not an init script. Reloads and later contexts never
    // receive this nonserializable provenance from their creation owner.
    await page.evaluate(async (credential) => {
      const fixture = (globalThis as BrowserGlobal).syncFixture;
      await fixture.open("owner", credential, ({ database, binding, assertCurrent }) => {
        let used = false;
        return { kind: "created-for-this-open", beginEstablishment(candidate, scope) {
          if (used || candidate !== database || scope.actorId !== binding.actorId || scope.targetId !== binding.targetId) {
            throw new Error("Creation provenance cannot be reused or rebound");
          }
          used = true;
          assertCurrent();
          return assertCurrent;
        } };
      });
    }, session);
  } };
}

async function save(page: Page, title: string) {
  await page.getByLabel("Title", { exact: true }).fill(title);
  await press(page, "save-draft");
  assert.ok((await page.locator("#saved-draft").innerText()).startsWith(title + " · draft "));
}

async function titleIs(page: Page, title: string) {
  await page.waitForFunction((expected) => {
    const input = document.getElementById("note-title");
    return input instanceof HTMLInputElement && input.value === expected;
  }, title);
}

function noReplication(requests: readonly string[]) {
  assert.equal(requests.some((url) => new URL(url).origin === inertEndpoint), false,
    "the recovery-only Host never starts a connection to the inert projection endpoint");
}

async function authDenied(page: Page, noteId: string) {
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().accessAllowed), false);
  await titleIs(page, "");
  assert.deepEqual(await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().exportDraft(id), noteId),
    { kind: "refused", reason: { code: "notes.access-expired" } });
}

async function rejectQueryOnce(context: BrowserContext, authority: NotesAuthorityTestHandle, path: "authority" | "outcome") {
  await context.route("**/notes/recovery/" + path, async (route) => {
    authority.setSessionAccess(authority.session, { allowed: false });
    await route.continue(); // The actual owner performs the HTTP403 rejection.
  }, { times: 1 });
}

/** Forward once to the real owner, then withhold its acknowledgement at the browser boundary. */
async function resumeWithoutAcknowledgement(page: Page, context: BrowserContext) {
  const url = new URL("/rename", page.url()).href;
  const interception = { started: false };
  const completed = Promise.withResolvers<void>();
  const failures: unknown[] = [];
  const handle = async (route: Route) => {
    interception.started = true;
    try {
      const response = await route.fetch({ maxRetries: 0 });
      assert.equal(response.status(), 200, "the actual owner accepted the original submission");
      const result: unknown = await response.json();
      assert.equal(result, "committed", "the actual owner committed before the acknowledgement was withheld");
    } catch (failure) { failures.push(failure); }
    try { await route.abort("failed"); } catch (failure) { failures.push(failure); }
    completed.resolve();
  };
  try {
    await context.route(url, handle, { times: 1 });
    await press(page, "resume-original");
    assert.equal(interception.started, true, "Resume dispatched the original command through the browser fault boundary");
    await completed.promise;
  } catch (failure) { failures.push(failure); }
  finally {
    try { await context.unroute(url, handle); } catch (failure) { failures.push(failure); }
    if (interception.started) { await completed.promise; }
  }
  if (failures.length > 0) { throw new AggregateError(failures, "The browser acknowledgement-loss boundary failed"); }
}

function regrant(authority: NotesAuthorityTestHandle) {
  authority.setSessionAccess(authority.session, { allowed: true, expiresAt: Date.now() + 2 * 60 * 60_000 });
}

async function lateQueryDenial(page: Page, context: BrowserContext, authority: NotesAuthorityTestHandle,
  path: "authority" | "outcome") {
  const received = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await context.route("**/notes/recovery/" + path, async (route) => {
    try {
      authority.setSessionAccess(authority.session, { allowed: false });
      const response = await route.fetch();
      assert.equal(response.status(), 403, "the delayed denial is the actual owner's response");
      received.resolve();
      await release.promise;
      await route.fulfill({ response });
    } catch (error) {
      received.reject(error);
      throw error;
    }
  }, { times: 1 });
  await page.locator(path === "outcome" ? "#check-original" : "#connect").click();
  try {
    await received.promise;
    regrant(authority);
    await page.evaluate((session) => (globalThis as BrowserGlobal).syncFixture.refreshCredentials(session), authority.session);
  } finally { release.resolve(); }
  await page.waitForFunction(() => document.body.getAttribute("aria-busy") === "false");
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().accessAllowed), true,
    "a delayed denial from the old generation cannot revoke refreshed access");
}

async function blockedCachedStorage(browser: CreatedBrowser) {
  const state = await browser.page.evaluate(async () => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    const original = Object.getOwnPropertyDescriptor(Storage.prototype, "getItem");
    if (original === undefined) { throw new Error("Missing Storage.getItem descriptor"); }
    Object.defineProperty(Storage.prototype, "getItem", {
      ...original,
      value: () => { throw new DOMException("Storage blocked", "SecurityError"); },
    });
    try { await fixture.openCached("owner"); }
    catch { return fixture.state(); }
    finally { Object.defineProperty(Storage.prototype, "getItem", original); }
    throw new Error("A blocked cache must refuse opening");
  });
  assert.equal(state.error, "browser.cached-scope-unavailable");
  assert.equal(state.account, null);
  assert.equal(state.accessAllowed, false);
}

async function custodyControls(resources: Resources, directory: string, url: string, authority: NotesAuthorityTestHandle) {
  for (const kind of ["missing", "corrupt"] as const) {
    const browser = await createdBrowser(resources, directory, url);
    await browser.firstOpen(authority.session);
    const initial = await browser.page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state());
    assert.equal(initial.noteId, null);
    assert.equal(initial.scopeRecovery?.admission.kind, "open");
    if (kind === "missing") {
      const expired = await browser.page.evaluate((advance) => {
        const fixture = (globalThis as BrowserGlobal).syncFixture;
        const observations: string[] = [];
        const stop = fixture.subscribe((state) => { observations.push(state.scopeRecovery?.admission.kind ?? "none"); });
        fixture.advanceClock(advance);
        stop();
        return { observations, state: fixture.state() };
      }, validity + 1_000);
      assert.equal(expired.state.accessAllowed, true, "command expiry does not revoke still-current access");
      assert.equal(expired.state.scopeRecovery?.admission.kind, "held");
      assert.ok(expired.observations.includes("held"), "empty-FIFO/no-note expiry is observable");
    }
    await browser.page.evaluate((fault) => (globalThis as BrowserGlobal).syncFixture.damageRecoveryCustody(fault), kind);
    await browser.page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.close());
    await browser.page.reload();
    await browser.page.waitForFunction(() => "syncFixture" in globalThis);
    await browser.page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.ready);
    await browser.page.getByLabel("Test session").fill(authority.session);
    await press(browser.page, "connect");
    assert.equal(await browser.page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().scopeRecovery?.admission.kind), "held");
    assert.ok((await browser.page.locator("#message").innerText()).includes("remain paused"));
    noReplication(browser.requests);
    await browser.context.close();
  }
  const blocked = await createdBrowser(resources, directory, url);
  await blockedCachedStorage(blocked);
  await blocked.context.close();
  const failedCleanup = await createdBrowser(resources, directory, url);
  await failedOpeningCleanup(failedCleanup.page, authority.session);
  noReplication(failedCleanup.requests);
  await failedCleanup.context.close();
  const failed = await createdBrowser(resources, directory, url);
  await rejectQueryOnce(failed.context, authority, "authority");
  await assert.rejects(failed.firstOpen(authority.session));
  regrant(authority);
  await assert.rejects(failed.page.evaluate((session) => (globalThis as BrowserGlobal).syncFixture.open("owner", session, () => {
    throw new Error("A second creation factory must never be invoked");
  }), authority.session), /first recovery Host opening/u);
  await failed.page.evaluate((session) => (globalThis as BrowserGlobal).syncFixture.open("owner", session), authority.session);
  const result = await failed.page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.connect());
  assert.equal(result.kind, "recovery-only", "failed first establishment cannot be retried by ordinary open");
  noReplication(failed.requests);
  await failed.context.close();
}

/** Real owner restart plus native SQLite write refusal leave cleanup debt on the Host. */
async function recoveryCloseFailure(browser: CreatedBrowser, session: string, noteId: string) {
  const page = browser.page;
  await page.evaluate((credential) => (globalThis as BrowserGlobal).syncFixture.refreshCredentials(credential), session);
  const connection = await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.connect());
  assert.deepEqual(connection, { kind: "unavailable", reason: { code: "notes.recovery-storage-unavailable" } });
  const failed = await page.evaluate(async (id) => {
    const fixture = (globalThis as BrowserGlobal).syncFixture;
    const client = fixture.client();
    const first = fixture.close();
    const concurrent = fixture.close();
    const outcomes = await Promise.allSettled([first, concurrent]);
    const openings = await Promise.allSettled([fixture.openCached("owner"), fixture.open("other", "unused-test-session")]);
    return {
      shared: first === concurrent,
      outcomes: outcomes.map((value) => value.status),
      openingsBlocked: openings.map((value) => value.status === "rejected" && value.reason instanceof Error &&
        value.reason.message === "Close the current scope before opening another"),
      read: await client.read(id), exported: await client.exportDraft(id),
      saved: await client.saveDraft({ noteId: id, title: "sealed input", expectedDraftRevision: 0 }),
      state: fixture.state(),
    };
  }, noteId);
  assert.equal(failed.shared, true);
  assert.deepEqual(failed.outcomes, ["rejected", "rejected"]);
  assert.deepEqual(failed.openingsBlocked, [true, true]);
  assert.deepEqual(failed.read, { kind: "unavailable", reason: { code: "notes.scope-closed" } });
  assert.deepEqual(failed.exported, { kind: "refused", reason: { code: "notes.scope-closed" } });
  assert.deepEqual(failed.saved, { kind: "refused", reason: { code: "notes.scope-closed" } });
  assert.equal(failed.state.closeState, "retryable");
  assert.equal(failed.state.accessAllowed, false);
  assert.equal(failed.state.error, "browser.close-failed");
  assert.equal(await page.locator("#open-cached").isDisabled(), true);
  assert.equal(await page.locator("#close").innerText(), "Retry closing");
  // Only the existing TEST storage flag is repaired. User writes remain sealed.
  await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.setStorageReadOnly(false));
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().accessAllowed), false);
  await press(page, "close");
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().closeState), "idle");
  await press(page, "open-cached");
  const reopened = await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state());
  assert.equal(reopened.scopeRecovery?.admission.kind, "held", "successful retry persisted the continuity hold before releasing the DB");
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.pending()), false);
  noReplication(browser.requests);
  await browser.context.close();
}

/** Actual owner HTTP/PG, native SQLite and renderer. Projection seeding is setup,
 * not replication or restored-stream qualification; the legacy journey owns that. */
async function recordOriginal(browser: CreatedBrowser, authority: NotesAuthorityTestHandle, source: Pool) {
  const { page, context } = browser;
  const noteId = randomUUID();
  await source.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'actual owner initial', 1)", [noteId]);
  const ownerRows = await source.query<{ id: string; title: string; revision: number }>(
    "SELECT id, title, revision FROM notes WHERE id = $1", [noteId]);
  await page.evaluate((rows) => (globalThis as BrowserGlobal).syncFixture.prepareProjection(rows), ownerRows.rows);
  await page.getByLabel("Note ID").fill(noteId);
  await press(page, "select-note");
  await save(page, "original bounded submission");
  await press(page, "send-draft");
  const original = await queueBytes(page);
  const selected = await page.evaluate((id) => (globalThis as BrowserGlobal).syncFixture.client().read(id), noteId);
  assert.equal(selected.kind, "available");
  const requestId = selected.value.submission?.requestId;
  assert.ok(requestId !== undefined);
  await save(page, "newer saved draft");
  await page.getByLabel("Title", { exact: true }).fill("newer unsaved editor");
  await page.locator("#resume-original").waitFor({ state: "visible" });
  await resumeWithoutAcknowledgement(page, context);
  await titleIs(page, "newer unsaved editor");
  assert.equal(await queueBytes(page), original,
    "Post-commit acknowledgement loss retains the original queue; owner attempts: " + String(authority.attempts.get(requestId)));
  assert.equal(authority.attempts.get(requestId), 1);
  assert.deepEqual((await source.query("SELECT title, revision FROM notes WHERE id = $1", [noteId])).rows,
    [{ title: "original bounded submission", revision: 2 }]);
  assert.deepEqual(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes()), ownerRows.rows,
    "the accepted effect did not fabricate replicated projection advancement");

  await lateQueryDenial(page, context, authority, "outcome");
  await titleIs(page, "newer unsaved editor");
  assert.equal(await queueBytes(page), original);
  await rejectQueryOnce(context, authority, "outcome");
  await press(page, "check-original");
  await authDenied(page, noteId);
  assert.equal(await page.locator("#original-outcome").isHidden(), true);
  assert.equal(await queueBytes(page), original);
  regrant(authority);
  await page.evaluate((session) => (globalThis as BrowserGlobal).syncFixture.refreshCredentials(session), authority.session);
  await titleIs(page, "newer unsaved editor");
  await press(page, "check-original");
  await titleIs(page, "newer unsaved editor");
  const checked = page.locator("#original-outcome");
  assert.equal(await checked.isVisible(), true);
  assert.match(await checked.innerText(), /Original result found: committed\. Checking did not complete the queue\./u);
  assert.equal(await queueBytes(page), original);
  assert.equal(authority.attempts.get(requestId), 1, "Check only resolves the original result");
  return { noteId, requestId, original, ownerRows };
}

export async function browserRetentionJourney(t: TestContext) {
  const key = process.env.PS_CLIENT_AUTH_KEY;
  assert.ok(key !== undefined && key.length > 0);
  const resources: Resources = { cleanup: [], pageErrors: [] };
  t.after(async () => {
    const failures: unknown[] = [];
    for (const close of resources.cleanup.toReversed()) {
      try { await close(); } catch (failure) { failures.push(failure); }
    }
    if (failures.length > 0) { throw new AggregateError(failures, "Recovery browser cleanup failed"); }
  });
  const directory = await mkdtemp(join(tmpdir(), "notes-retention-browser-"));
  resources.cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const pg = await createPgRestoreFixture();
  resources.cleanup.push(() => pg.close());
  const targetId = "notes-browser-" + randomUUID();
  const now = Date.now();
  const ownerOptions = { recovery: { targetId, clock: { now: () => now }, policy: {
    maximumCommandValidityMs: validity, fullResultGraceMs: validity * 2,
    maximumClockSkewMs: 1_000, recoveryGraceMs: 60_000,
  } } };
  let authority = await startAuthority(pg.source, inertEndpoint, Buffer.from(key, "base64url"), ownerOptions);
  let ownerClosed = false;
  resources.cleanup.push(async () => { if (!ownerClosed) { await authority.close(); } });
  authority.activateFreshTarget();
  regrant(authority);
  const built = join(directory, "retention-build");
  const build = await buildBrowserReference(built, 2, { profile: "retention", targetId });
  let server = await serveBrowserReference(built, authority.handleRequest);
  let serverClosed = false;
  resources.cleanup.push(async () => { if (!serverClosed) { await server.close(); } });
  const url = server.url;
  await custodyControls(resources, directory, url, authority);

  const created = await createdBrowser(resources, directory, url);
  let context = created.context;
  let page = created.page;
  let requests = created.requests;
  const profile = created.profile;
  await created.firstOpen(authority.session);
  const { noteId, requestId, original, ownerRows } = await recordOriginal(created, authority, pg.source);
  noReplication(requests);

  const closingFault = await createdBrowser(resources, directory, url);
  await closingFault.firstOpen(authority.session);
  await closingFault.page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.setStorageReadOnly(true));
  await authority.close(); ownerClosed = true;
  authority = await startAuthority(pg.source, inertEndpoint, Buffer.from(key, "base64url"), ownerOptions);
  ownerClosed = false;
  regrant(authority); // Restarted Target stays closed; never activate it again.
  await server.close(); serverClosed = true;
  server = await serveBrowserReference(built, authority.handleRequest); serverClosed = false;
  await recoveryCloseFailure(closingFault, authority.session, noteId);
  await page.getByLabel("Test session").fill(authority.session);
  await press(page, "connect");
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().scopeRecovery?.admission.kind), "held");
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().connected), false);
  await titleIs(page, "newer unsaved editor");
  assert.equal(authority.attempts.size, 0);
  await lateQueryDenial(page, context, authority, "authority");
  await titleIs(page, "newer unsaved editor");
  await rejectQueryOnce(context, authority, "authority");
  await press(page, "connect");
  await authDenied(page, noteId);
  regrant(authority);
  await page.evaluate((session) => (globalThis as BrowserGlobal).syncFixture.refreshCredentials(session), authority.session);
  await titleIs(page, "newer unsaved editor");
  await press(page, "close"); // Explicit close intentionally saves that editor.
  noReplication(requests);
  await page.waitForFunction(() => (globalThis as BrowserGlobal).syncFixture.state().assetsReady && navigator.serviceWorker.controller !== null);
  const firstProcess = context.browser();
  assert.ok(firstProcess !== null);
  await context.close();
  assert.equal(firstProcess.isConnected(), false);
  ({ context, requests } = await contextFor(resources, profile, true));
  page = await pageReady(context, resources, url);
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().hasSession), false);
  assert.equal(await queueBytes(page), original);
  const saved = await exported(page, noteId);
  await page.getByLabel("Title", { exact: true }).fill("offline newer editor");
  const beforeResume = requests.length;
  await page.locator("#resume-original").waitFor({ state: "visible" });
  await press(page, "resume-original");
  await titleIs(page, "offline newer editor");
  assert.equal(await exported(page, noteId), saved);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.pending()), false);
  assert.equal(requests.slice(beforeResume).some((value) => /^\/(?:credentials|rename|notes\/recovery)(?:\/|$)/u.test(new URL(value).pathname)), false);
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state().scopeRecovery?.admission.kind), "held");
  assert.equal(await page.locator("#send-draft").isDisabled(), true);
  assert.equal(authority.attempts.size, 0, "receipt-only completion did not resubmit to the restarted owner");
  assert.deepEqual(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.notes()), ownerRows.rows);
  assert.ok((await page.locator("#server-state").innerText()).includes("Cached; continuity unconfirmed"));
  await save(page, "offline newer editor");
  await page.getByLabel("Note ID").fill("");
  await press(page, "select-note");
  await press(page, "close");
  noReplication(requests);
  const secondProcess = context.browser();
  assert.ok(secondProcess !== null);
  await context.close();
  assert.equal(secondProcess.isConnected(), false);
  ({ context, requests } = await contextFor(resources, profile, true));
  page = await pageReady(context, resources, url);
  const empty = await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.state());
  assert.equal(empty.noteId, null);
  assert.equal(empty.scopeRecovery?.admission.kind, "held", "empty FIFO and cold reopening cannot erase the sticky scope hold");
  assert.equal(await page.evaluate(() => (globalThis as BrowserGlobal).syncFixture.pending()), false);
  assert.equal(await page.locator("#recovery-status").isVisible(), true);
  await page.getByLabel("Note ID").fill(noteId);
  await press(page, "select-note");
  await titleIs(page, "offline newer editor");
  noReplication(requests);
  assert.deepEqual(resources.pageErrors, []);
  const output = process.env.SYNC_QUALIFICATION_OUTPUT;
  if (output !== undefined) {
    await mkdir(output, { recursive: true });
    await page.screenshot({ path: join(output, "browser-retention-held.png"), fullPage: true });
    await writeFile(join(output, "browser-retention.json"), JSON.stringify({
      format: 1, profile: "bounded-notes-recovery-cooperative-host", build, engines: pg.versions,
      projectionSetup: "Actual isolated owner rows copied through the public client API; no stream or rebootstrap claim",
      coldProcessRestarts: 2, originalRequestId: requestId,
      completed: ["fresh creation and failed/repeated bootstrap", "missing/corrupt custody after reload", "empty-FIFO deadline notification",
        "failed opening and native closing refusal retain sealed ownership until explicit cleanup retry; creation provenance stays consumed",
        "read-only Check and one-pass Resume preserve newer editor", "current query403 seals access; old query403 cannot revoke refreshed access",
        "real SQLite hold-write refusal retains sealed DB ownership until successful explicit cleanup retry", "held Connect starts no replication",
        "receipt-only completion without bearer or network", "sticky hold after completion and cold reopening"],
    }, null, 2) + "\n");
  }
}
