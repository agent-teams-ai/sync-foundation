import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createProcessExecutor, isProcessRuntimeError } from "node-or-bun";
import type { ProcessRunResult } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";
import { Pool } from "pg";
import type { BrowserContext, Page } from "playwright";
import { referenceServiceEnvironment } from "./reference-app.config.ts";
import type { ReferenceAppConfig } from "./reference-app.config.ts";

export const processes = createProcessExecutor(createNodeProcessAdapter());
type AppOutcome = { readonly status: "fulfilled"; readonly value: ProcessRunResult }
  | { readonly status: "rejected"; readonly reason: unknown };
export interface RunningApp {
  readonly cancellation: AbortController;
  readonly completed: Promise<AppOutcome>;
  readonly observation: { outcome: AppOutcome | undefined };
  stopped: boolean;
}
export interface ReadyApp { readonly url: string; readonly session: string; readonly noteId: string }

export function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}
export function digest(value: Uint8Array | string): string { return createHash("sha256").update(value).digest("hex"); }

export async function normal(directory: string, action: string, args: readonly string[] = []) {
  const result = await processes.run({ command: process.execPath, args: ["reference-app.cli.ts", action, ...args],
    cwd: directory, timeoutMs: 480_000, strictUtf8: true });
  if (result.exitCode !== 0 || result.signal !== null) {
    process.stdout.write(result.stdout); process.stderr.write(result.stderr);
  }
  assert.equal(result.signal, null, "ordinary command must exit without a signal: " + action);
  assert.equal(result.exitCode, 0, "ordinary command must succeed: " + action);
  return result;
}

export function launch(directory: string, args: readonly string[] = []): RunningApp {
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

export async function ready(directory: string, app: RunningApp): Promise<ReadyApp> {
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

export async function stop(directory: string, app: RunningApp, url?: string) {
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

export async function docker(directory: string, config: ReferenceAppConfig, args: readonly string[]) {
  const result = await processes.run({ command: "docker", args, cwd: directory,
    environment: await referenceServiceEnvironment(directory, config), timeoutMs: 180_000, strictUtf8: true });
  assert.equal(result.exitCode, 0, "owned disposable Docker control must succeed");
  assert.equal(result.signal, null);
  return result.stdout;
}

export async function ownerSnapshot(config: ReferenceAppConfig, noteId: string, database = "fixture") {
  const pool = new Pool({ connectionString: "postgresql://fixture:fixture@127.0.0.1:" + String(config.postgresPort) + "/" + database,
    connectionTimeoutMillis: 5_000 });
  try {
    const note = (await pool.query<{ title: string; revision: number }>(
      "SELECT title, revision FROM notes WHERE id = $1 AND owner_id = 'fixture-owner'", [noteId])).rows;
    const receipts = (await pool.query<{ request_id: string; status: string }>(
      "SELECT request_id, status FROM command_receipts WHERE actor = 'fixture-owner' AND target_id = $1 ORDER BY request_id", [config.targetId])).rows;
    return { note, receipts };
  } finally { await pool.end(); }
}

export async function textIs(page: Page, id: string, text: string) {
  try {
    await page.waitForFunction((expected) => document.getElementById(expected.id)?.textContent === expected.text,
      { id, text }, { timeout: 60_000 });
  } catch (failure) {
    // Report state without dumping localStorage, request headers, bearer or
    // actual draft text. Distinguish scope opening from an observation timeout.
    const state = await page.evaluate((elementId) => ({
      element: elementId,
      present: document.getElementById(elementId) !== null,
      empty: (document.getElementById(elementId)?.textContent ?? "").length === 0,
      placeholder: document.getElementById(elementId)?.textContent === "—",
      offline: document.getElementById("offline-status")?.textContent,
      connection: document.getElementById("connection-status")?.textContent,
      busy: document.body.getAttribute("aria-busy"),
      controlled: navigator.serviceWorker.controller !== null,
      online: navigator.onLine,
    }), id).catch(() => ({ element: id, pageUnavailable: true }));
    throw new Error("Standalone text witness did not settle: " + JSON.stringify(state), { cause: failure });
  }
}

export async function openPage(context: BrowserContext, url: string, errors: string[], commands: string[]) {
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

