import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createProcessExecutor, isProcessRuntimeError } from "node-or-bun";
import type { ProcessRunResult } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";
import { Pool } from "pg";
import { chromium } from "playwright";
import type { BrowserContext, Page } from "playwright";
import { press } from "./browser-recovery.test-support.ts";
import { readReferenceAppConfig, referenceComposeArgs, referenceServiceEnvironment } from "./reference-app.config.ts";
import type { ReferenceAppConfig } from "./reference-app.config.ts";

const processes = createProcessExecutor(createNodeProcessAdapter());
type AppOutcome = { readonly status: "fulfilled"; readonly value: ProcessRunResult }
  | { readonly status: "rejected"; readonly reason: unknown };
interface RunningApp {
  readonly cancellation: AbortController;
  readonly completed: Promise<AppOutcome>;
  readonly observation: { outcome: AppOutcome | undefined };
  stopped: boolean;
}
interface ReadyApp { readonly url: string; readonly session: string; readonly noteId: string }

function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}
function digest(value: Uint8Array | string): string { return createHash("sha256").update(value).digest("hex"); }

async function normal(directory: string, action: string, args: readonly string[] = []) {
  const result = await processes.run({ command: process.execPath, args: ["reference-app.cli.ts", action, ...args],
    cwd: directory, timeoutMs: 480_000, strictUtf8: true });
  if (result.exitCode !== 0 || result.signal !== null) {
    process.stdout.write(result.stdout); process.stderr.write(result.stderr);
  }
  assert.equal(result.signal, null, "ordinary command must exit without a signal: " + action);
  assert.equal(result.exitCode, 0, "ordinary command must succeed: " + action);
  return result;
}

function launch(directory: string, args: readonly string[] = []): RunningApp {
  const cancellation = new AbortController();
  const observation: RunningApp["observation"] = { outcome: undefined };
  const completed = processes.run({ command: process.execPath, args: ["reference-app.cli.ts", "start", ...args],
    cwd: directory, timeoutMs: 240_000, strictUtf8: true, signal: cancellation.signal,
  }).then((value): AppOutcome => {
    observation.outcome = { status: "fulfilled", value };
    return observation.outcome;
  }, (reason: unknown): AppOutcome => {
    observation.outcome = { status: "rejected", reason };
    return observation.outcome;
  });
  return { cancellation, completed, observation, stopped: false };
}

async function ready(directory: string, app: RunningApp): Promise<ReadyApp> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    assert.equal(app.observation.outcome === undefined, true, "the ordinary foreground app must stay running until requested to close");
    try {
      const value = record(JSON.parse(await readFile(join(directory, ".local/run.json"), "utf8")));
      if (value.state === "running") {
        assert.equal(typeof value.url, "string");
        assert.equal(typeof value.session, "string");
        assert.equal(typeof value.noteId, "string");
        assert.ok(typeof value.url === "string" && typeof value.session === "string" && typeof value.noteId === "string");
        return { url: value.url, session: value.session, noteId: value.noteId };
      }
    } catch (failure) {
      if (!(failure instanceof SyntaxError || (failure instanceof Error && "code" in failure && failure.code === "ENOENT"))) { throw failure; }
    }
    await delay(100);
  }
  throw new Error("The normal foreground app did not publish readiness within 30 seconds");
}

async function stop(directory: string, app: RunningApp, url?: string) {
  if (app.stopped) { return; }
  app.cancellation.abort();
  const outcome = await app.completed;
  // This is an intentional executor cancellation, not an ordinary successful run.
  // The app's native SIGTERM handler must still finish and actually exit zero.
  assert.equal(outcome.status, "rejected");
  assert.ok(isProcessRuntimeError(outcome.reason));
  assert.equal(outcome.reason.code, "cancelled");
  assert.equal(outcome.reason.facts.observedExit?.exitCode, 0);
  assert.equal(outcome.reason.facts.observedExit.signal, null);
  assert.equal(outcome.reason.facts.incompleteCustody, false);
  assert.equal(outcome.reason.output?.stdout.includes("SYNC_REFERENCE_APP_CLOSED\n"), true);
  await assert.rejects(readFile(join(directory, ".local/run.json")), { code: "ENOENT" });
  if (url !== undefined) { await assert.rejects(fetch(url, { signal: AbortSignal.timeout(1_000) })); }
  app.stopped = true;
}

async function docker(directory: string, config: ReferenceAppConfig, args: readonly string[]) {
  const result = await processes.run({ command: "docker", args, cwd: directory,
    environment: await referenceServiceEnvironment(directory, config), timeoutMs: 180_000, strictUtf8: true });
  assert.equal(result.exitCode, 0, "owned disposable Docker control must succeed");
  assert.equal(result.signal, null);
  return result.stdout;
}

async function ownerSnapshot(config: ReferenceAppConfig, noteId: string) {
  const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:" + String(config.postgresPort) + "/fixture",
    connectionTimeoutMillis: 5_000 });
  try {
    const note = (await pool.query<{ title: string; revision: number }>(
      "SELECT title, revision FROM notes WHERE id = $1 AND owner_id = 'fixture-owner'", [noteId])).rows;
    const receipts = (await pool.query<{ request_id: string; status: string }>(
      "SELECT request_id, status FROM command_receipts WHERE actor = 'fixture-owner' AND target_id = $1", [config.targetId])).rows;
    return { note, receipts };
  } finally { await pool.end(); }
}

async function textIs(page: Page, id: string, text: string) {
  await page.waitForFunction((expected) => document.getElementById(expected.id)?.textContent === expected.text,
    { id, text }, { timeout: 60_000 });
}

async function openPage(context: BrowserContext, url: string, errors: string[], commands: string[]) {
  context.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/rename") {
      const body = request.postData();
      if (body !== null) { commands.push(body); }
    }
  });
  const page = context.pages()[0] ?? await context.newPage();
  page.on("pageerror", (failure) => { errors.push(failure.message); });
  await page.goto(url);
  await textIs(page, "app-version", "v2");
  assert.equal(await page.evaluate(() => "syncFixture" in globalThis), false,
    "the ordinary app exposes no qualification-only opening or storage controls");
  return page;
}

async function mismatchRefused(directory: string, original: Uint8Array) {
  const path = join(directory, ".local/reference-app.json");
  const config = record(JSON.parse(Buffer.from(original).toString("utf8")));
  let failed: { readonly error: unknown } | undefined;
  try {
    await writeFile(path, JSON.stringify({ ...config, targetId: "reference-" + randomUUID() }) + "\n");
    const result = await processes.run({ command: process.execPath, args: ["reference-app.cli.ts", "start"],
      cwd: directory, timeoutMs: 30_000, strictUtf8: true });
    assert.notEqual(result.exitCode, 0);
    assert.equal(result.signal, null);
    assert.equal(result.stderr.includes("Build the ordinary full-stream app for this exact Target"), true);
    await assert.rejects(readFile(join(directory, ".local/run.json")), { code: "ENOENT" });
    // Matching frontend bytes do not grant ownership of an existing PG volume.
    await normal(directory, "build");
    const rebound = await processes.run({ command: process.execPath, args: ["reference-app.cli.ts", "start"],
      cwd: directory, timeoutMs: 30_000, strictUtf8: true });
    assert.notEqual(rebound.exitCode, 0);
    assert.equal(rebound.signal, null);
    assert.equal(rebound.stderr.includes("Reference database belongs to another Target"), true);
    await assert.rejects(readFile(join(directory, ".local/run.json")), { code: "ENOENT" });
  } catch (error) { failed = { error }; }
  try {
    await writeFile(path, original);
    await normal(directory, "build");
  } catch (cleanupFailure) {
    throw new AggregateError([...(failed === undefined ? [] : [failed.error]), cleanupFailure],
      "Reference configuration/build restoration failed", { cause: cleanupFailure });
  }
  if (failed !== undefined) { throw failed.error; }
}

async function sharedJourney(directory: string, config: ReferenceAppConfig, profile: string, originalTitle: string, errors: string[]) {
  await normal(directory, "build", ["--multi-tab"]);
  const wrong = await processes.run({ command: process.execPath, args: ["reference-app.cli.ts", "start"],
    cwd: directory, timeoutMs: 30_000, strictUtf8: true });
  assert.notEqual(wrong.exitCode, 0);
  assert.match(wrong.stderr, /exact Target and profile/u);
  await assert.rejects(readFile(join(directory, ".local/run.json")), { code: "ENOENT" });
  const app = launch(directory, ["--multi-tab"]);
  let context: BrowserContext | undefined;
  try {
    const running = await ready(directory, app);
    const commands: string[] = [];
    context = await chromium.launchPersistentContext(join(profile, "shared"), { headless: true });
    const first = await openPage(context, running.url, errors, commands);
    await first.getByLabel("Test session").fill(running.session);
    await press(first, "open-account");
    await press(first, "connect");
    await first.getByLabel("Note ID").fill(running.noteId);
    await press(first, "select-note");
    await textIs(first, "server-state", originalTitle + " · revision 2");
    await textIs(first, "offline-status", "Ready to reopen offline");
    await first.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const second = await context.newPage();
    second.on("pageerror", (failure) => { errors.push(failure.message); });
    await second.goto(running.url);
    await textIs(second, "server-state", originalTitle + " · revision 2");
    assert.equal(await second.evaluate(() => "syncFixture" in globalThis), false);
    await second.getByLabel("Test session").fill(running.session);
    await press(second, "connect");
    await press(first, "disconnect");
    await context.setOffline(true);
    const title = "Shared standalone offline draft " + randomUUID();
    await first.getByLabel("Title", { exact: true }).fill(title);
    await press(first, "save-draft");
    await press(first, "send-draft");
    await textIs(second, "saved-draft", title + " · draft 1");
    await textIs(second, "submission-status", "Pending or awaiting confirmation · original text: " + title);
    assert.equal((await ownerSnapshot(config, running.noteId)).receipts.length, 1);
    await first.close();
    await context.close();
    context = await chromium.launchPersistentContext(join(profile, "shared"), { headless: true, offline: true });
    const reopened = await openPage(context, running.url, errors, commands);
    await textIs(reopened, "saved-draft", title + " · draft 1");
    await textIs(reopened, "submission-status", "Pending or awaiting confirmation · original text: " + title);
    await context.setOffline(false);
    await reopened.getByLabel("Test session").fill(running.session);
    await press(reopened, "connect");
    await textIs(reopened, "server-state", title + " · revision 3");
    await textIs(reopened, "submission-status", "Accepted and observed · original text: " + title);
    const accepted = await ownerSnapshot(config, running.noteId);
    assert.deepEqual(accepted.note, [{ title, revision: 3 }]);
    assert.equal(accepted.receipts.length, 2);
    assert.ok(commands.length > 0);
    assert.equal(new Set(commands).size, 1);
    return { pages: 2, profileMismatchRefused: true, coldOfflineReopen: true,
      sharedDraftAndSubmissionObserved: true, ownerEffects: 1, terminalReceipts: 1 };
  } finally {
    try { await context?.close(); }
    finally { await stop(directory, app); }
  }
}

await test("documented standalone app preserves offline work and server data through ordinary lifecycle", { timeout: 540_000 }, async (t) => {
  const directory = process.env.SYNC_EXAMPLE_DIRECTORY;
  assert.ok(directory !== undefined && isAbsolute(directory), "Run the outside-workspace example qualification");
  const manifest = record(JSON.parse(await readFile(join(directory, "package.json"), "utf8")));
  const scripts = record(manifest.scripts);
  for (const [script, action] of [["setup:local", "init"], ["build", "build"], ["services:up", "services:up"],
    ["services:down", "services:down"], ["start", "start"]] as const) {
    assert.equal(scripts[script], "node reference-app.cli.ts " + action, "execute the identical documented Node entrypoint");
  }
  const profile = await mkdtemp(join(tmpdir(), "sync-first-app-browser-"));
  const apps: RunningApp[] = [];
  const pageErrors: string[] = [];
  const commands: string[] = [];
  let context: BrowserContext | undefined;
  let config: ReferenceAppConfig | undefined;
  let ownsServices = false;
  t.after(async () => {
    const failures: unknown[] = [];
    try { await context?.close(); } catch (failure) { failures.push(failure); }
    for (const app of apps.toReversed()) { try { await stop(directory, app); } catch (failure) { failures.push(failure); } }
    if (config !== undefined && ownsServices) {
      try { await normal(directory, "services:down"); } catch (failure) { failures.push(failure); }
      // Only this qualification's previously absent project/volume is destroyed.
      // The normal documented down command was separately proven to retain data.
      try { await docker(directory, config, [...referenceComposeArgs(config), "down", "--volumes"]); }
      catch (failure) { failures.push(failure); }
    }
    try { await rm(profile, { recursive: true, force: true }); } catch (failure) { failures.push(failure); }
    if (failures.length > 0) { throw new AggregateError(failures, "Standalone example qualification cleanup failed"); }
  });
  const started = performance.now();
  await normal(directory, "init");
  const originalConfig = await readFile(join(directory, ".local/reference-app.json"));
  await normal(directory, "init");
  assert.equal(digest(await readFile(join(directory, ".local/reference-app.json"))), digest(originalConfig));
  config = await readReferenceAppConfig(directory);
  const setupMs = Math.round(performance.now() - started);
  const buildStarted = performance.now();
  await normal(directory, "build");
  const buildMs = Math.round(performance.now() - buildStarted);
  assert.equal((await docker(directory, config, ["volume", "ls", "--quiet", "--filter", "label=com.docker.compose.project=" + config.projectName])).trim(), "");
  assert.equal((await docker(directory, config, ["ps", "--all", "--quiet", "--filter", "label=com.docker.compose.project=" + config.projectName])).trim(), "");
  ownsServices = true;
  const servicesStarted = performance.now();
  await normal(directory, "services:up");
  const servicesStartMs = Math.round(performance.now() - servicesStarted);
  const applicationStarted = performance.now();
  const first = launch(directory); apps.push(first);
  const initial = await ready(directory, first);
  const applicationStartMs = Math.round(performance.now() - applicationStarted);
  const lease = await readFile(join(directory, ".local/run.json"));
  const secondStart = await processes.run({ command: process.execPath, args: ["reference-app.cli.ts", "start"],
    cwd: directory, timeoutMs: 30_000, strictUtf8: true });
  assert.notEqual(secondStart.exitCode, 0);
  assert.equal(secondStart.stderr.includes("An example run is already recorded"), true);
  assert.equal(digest(await readFile(join(directory, ".local/run.json"))), digest(lease));
  assert.equal(first.observation.outcome === undefined, true);

  const initialBrowserStarted = performance.now();
  context = await chromium.launchPersistentContext(profile, { headless: true });
  let page = await openPage(context, initial.url, pageErrors, commands);
  await page.getByLabel("Test session").fill(initial.session);
  await press(page, "open-account");
  await press(page, "connect");
  await page.getByLabel("Note ID").fill(initial.noteId);
  await press(page, "select-note");
  await textIs(page, "server-state", "Your first offline note · revision 1");
  await textIs(page, "offline-status", "Ready to reopen offline");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const initialBrowserReadyMs = Math.round(performance.now() - initialBrowserStarted);
  const offlineCommitStarted = performance.now();
  const title = "Saved offline through the standalone app " + randomUUID();
  await context.setOffline(true);
  await page.getByLabel("Title", { exact: true }).fill(title);
  await press(page, "save-draft");
  await press(page, "send-draft");
  await textIs(page, "saved-draft", title + " · draft 1");
  await textIs(page, "submission-status", "Pending or awaiting confirmation · original text: " + title);
  assert.deepEqual(await ownerSnapshot(config, initial.noteId), { note: [{ title: "Your first offline note", revision: 1 }], receipts: [] });
  const browser = context.browser();
  assert.ok(browser !== null);
  const chromiumVersion = browser.version();
  await context.close();
  assert.equal(browser.isConnected(), false);
  context = await chromium.launchPersistentContext(profile, { headless: true, offline: true });
  page = await openPage(context, initial.url, pageErrors, commands);
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  await textIs(page, "saved-draft", title + " · draft 1");
  await textIs(page, "submission-status", "Pending or awaiting confirmation · original text: " + title);
  assert.equal(await page.getByLabel("Title", { exact: true }).inputValue(), title);
  await context.setOffline(false);
  await page.getByLabel("Test session").fill(initial.session);
  await press(page, "connect");
  await textIs(page, "submission-status", "Accepted and observed · original text: " + title);
  await textIs(page, "server-state", title + " · revision 2");
  const accepted = await ownerSnapshot(config, initial.noteId);
  assert.deepEqual(accepted.note, [{ title, revision: 2 }]);
  assert.equal(accepted.receipts.length, 1);
  assert.equal(accepted.receipts[0]?.status, "committed");
  assert.ok(commands.length > 0);
  assert.equal(new Set(commands).size, 1, "every observed HTTP attempt preserves the same original command");
  const command = commands[0]; assert.ok(command !== undefined);
  assert.equal(record(JSON.parse(command)).requestId, accepted.receipts[0].request_id);
  const offlineCommitMs = Math.round(performance.now() - offlineCommitStarted);
  await context.close(); context = undefined;
  await stop(directory, first, initial.url);
  await mismatchRefused(directory, originalConfig);
  assert.deepEqual(await ownerSnapshot(config, initial.noteId), accepted, "a rejected Target cannot change the retained edit or receipt");
  await normal(directory, "services:down");
  assert.notEqual((await docker(directory, config, ["volume", "ls", "--quiet", "--filter", "label=com.docker.compose.project=" + config.projectName])).trim(), "");
  await normal(directory, "services:up");
  const restarted = launch(directory); apps.push(restarted);
  const current = await ready(directory, restarted);
  assert.equal(current.session !== initial.session, true, "normal restart rotates ephemeral sessions");
  assert.equal(current.url, initial.url);
  assert.equal(current.noteId, initial.noteId);
  assert.deepEqual(await ownerSnapshot(config, current.noteId), accepted, "normal stop/up and idempotent seed preserve the actual edit and receipt");
  context = await chromium.launchPersistentContext(profile, { headless: true });
  page = await openPage(context, current.url, pageErrors, commands);
  await page.getByLabel("Test session").fill(current.session);
  await press(page, "connect");
  await textIs(page, "server-state", title + " · revision 2");
  await context.close(); context = undefined;
  await stop(directory, restarted, current.url);
  const shared = await sharedJourney(directory, config, profile, title, pageErrors);
  await normal(directory, "services:down");
  assert.equal((await docker(directory, config, ["ps", "--all", "--quiet", "--filter", "label=com.docker.compose.project=" + config.projectName])).trim(), "");
  assert.deepEqual(pageErrors, []);
  const evidence = {
    qualification: "standalone-browser-first-app", sourceRevision: process.env.SYNC_QUALIFICATION_SOURCE_SHA ?? null,
    nodeVersion: process.versions.node, chromiumVersion, setupMs, buildMs, servicesStartMs,
    applicationStartMs, initialBrowserReadyMs, offlineCommitMs,
    totalMs: Math.round(performance.now() - started), measurements: "automated normal CLI and UI; installed toolchain/cache; not human onboarding",
    entrypointSha256: digest(await readFile(join(directory, "reference-app.cli.ts"))),
    setupPreservedConfiguration: true, secondStartRefused: true, mismatchedBuildTargetRefused: true,
    existingDatabaseTargetMismatchRefused: true,
    privateBrowserDiagnostics: false, coldOfflineProcessRestarts: 1, commandSha256: digest(command),
    sharedBrowser: shared,
    ownerEffects: 1, terminalReceipts: 1, servicesRestartPreservedData: true, seedPreservedEdits: true,
    foregroundStops: apps.length, stopOutcome: "cancelled; observed native exit 0; cleanup marker; removed readiness; closed HTTP port",
    ordinaryServiceStopRemovedVolumes: false, ordinaryServiceStopRemovedContainers: true,
    publicationQualified: false,
  };
  const output = process.env.SYNC_QUALIFICATION_OUTPUT;
  if (output !== undefined) {
    assert.ok(isAbsolute(output)); await mkdir(output, { recursive: true });
    await writeFile(join(output, "standalone-browser.json"), JSON.stringify(evidence, null, 2) + "\n");
  }
  t.diagnostic(JSON.stringify(evidence));
});
