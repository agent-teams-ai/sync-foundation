import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Pool } from "pg";
import { startAuthority } from "./authority.ts";
import { serveBrowserReference } from "./browser-build.ts";

export type ReferenceAppProfile = "legacy" | "multi-tab" | "recovery-only";

/** This ordinary disposable app owns its pool and servers, never the SDK. */
export interface ReferenceAppOptions {
  readonly databaseUrl: string;
  readonly powersyncEndpoint: string;
  readonly signingKey: Uint8Array;
  readonly targetId: string;
  readonly assetsDirectory: string;
  readonly port?: number;
  readonly profile?: ReferenceAppProfile;
}

export interface ReferenceApp {
  readonly url: string;
  readonly session: string;
  readonly otherSession: string;
  readonly noteId: string;
  readonly otherNoteId: string;
  readonly close: () => Promise<void>;
}

const noteId = "310d5975-ea53-4f41-9466-ab5298d40f18";
const otherNoteId = "f16a2738-4c7a-4f43-a3f5-faa50e1a0d9e";
const referenceTarget = /^reference-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u;

async function checkConfiguration(options: ReferenceAppOptions) {
  if (!referenceTarget.test(options.targetId)) { throw new Error("Reference Target must be reference- followed by its persisted UUID"); }
  const port = options.port ?? 4173;
  if (!Number.isSafeInteger(port) || port < 0 || port > 65_535) { throw new Error("Reference browser port must be an integer from 0 through 65535"); }
  if (options.signingKey.byteLength < 32) { throw new Error("Reference signing key must contain at least 32 bytes"); }
  const value: unknown = JSON.parse(await readFile(join(options.assetsDirectory, "reference-build.json"), "utf8"));
  if (typeof value !== "object" || value === null || !("version" in value) || value.version !== 2 ||
      !("profile" in value) || value.profile !== (options.profile ?? "legacy") || !("targetId" in value) || value.targetId !== options.targetId ||
      !("diagnostics" in value) || value.diagnostics !== false) {
    throw new Error("Build the ordinary full-stream app for this exact Target and profile before starting it");
  }
}

/** App bootstrap only: existing user edits and the database's first Target survive restart. */
async function prepareReferenceDatabase(pool: Pool, targetId: string, recoveryOnly: boolean) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    await client.query(`CREATE TABLE IF NOT EXISTS sync_reference_identity (
      id integer PRIMARY KEY CHECK (id = 1), target_id text NOT NULL
    )`);
    await client.query("ALTER TABLE sync_reference_identity ADD COLUMN IF NOT EXISTS restore_hold boolean NOT NULL DEFAULT false");
    const previous = (await client.query<{ target_id: string; restore_hold: boolean }>("SELECT target_id, restore_hold FROM sync_reference_identity WHERE id = 1")).rows[0];
    if (previous === undefined) {
      if (recoveryOnly) { throw new Error("Recovery requires an existing database bound to this Target"); }
      const existing = (await client.query<{ present: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM notes) OR EXISTS (SELECT 1 FROM command_receipts) AS present",
      )).rows[0];
      if (existing?.present !== false) { throw new Error("Existing reference data has no bound Target; use a separate empty reference database"); }
      await client.query("INSERT INTO sync_reference_identity (id, target_id) VALUES (1, $1) ON CONFLICT (id) DO NOTHING", [targetId]);
    }
    const bound = (await client.query<{ target_id: string; restore_hold: boolean }>("SELECT target_id, restore_hold FROM sync_reference_identity WHERE id = 1 FOR UPDATE")).rows[0];
    if (bound?.target_id !== targetId) { throw new Error("Reference database belongs to another Target; restore its original local configuration"); }
    if (bound.restore_hold && !recoveryOnly) { throw new Error("Restored reference database is held; use recovery-only mode"); }
    if (recoveryOnly) {
      await client.query("UPDATE sync_reference_identity SET restore_hold = true WHERE id = 1");
    } else {
      await client.query(`INSERT INTO notes (id, owner_id, title, revision) VALUES
        ($1, 'fixture-owner', 'Your first offline note', 1), ($2, 'fixture-other', 'Other account note', 1)
        ON CONFLICT (id) DO NOTHING`, [noteId, otherNoteId]);
    }
    const seeded = (await client.query<{ id: string; owner_id: string }>(
      "SELECT id, owner_id FROM notes WHERE id = ANY($1::uuid[])", [[noteId, otherNoteId]],
    )).rows;
    if (seeded.length !== 2 || !seeded.some((row) => row.id === noteId && row.owner_id === "fixture-owner") ||
        !seeded.some((row) => row.id === otherNoteId && row.owner_id === "fixture-other")) {
      throw new Error("Reference seed identities already belong to another account");
    }
    await client.query("COMMIT");
  } catch (failure) {
    try { await client.query("ROLLBACK"); }
    catch (rollbackFailure) {
      discard = true;
      throw new AggregateError([failure, rollbackFailure], "Reference setup and rollback failed", { cause: rollbackFailure });
    }
    throw failure;
  } finally { client.release(discard); }
}

/** Same ordinary start/stop boundary for the exported CLI and installed journey. */
export async function startReferenceApp(options: ReferenceAppOptions): Promise<ReferenceApp> {
  await checkConfiguration(options);
  const cleanup = new Set<() => Promise<void>>();
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (closing !== undefined) { return closing; }
    const attempt: Promise<void> = Promise.resolve().then(async () => {
      const failures: unknown[] = [];
      for (const dispose of [...cleanup].toReversed()) {
        try { await dispose(); cleanup.delete(dispose); }
        catch (failure) { failures.push(failure); }
      }
      if (failures.length > 0) { throw new AggregateError(failures, "Reference app cleanup failed"); }
      return;
    }).catch((failure: unknown) => {
      if (closing === attempt) { closing = undefined; }
      throw failure;
    });
    closing = attempt;
    return attempt;
  };
  const pool = new Pool({ connectionString: options.databaseUrl, connectionTimeoutMillis: 5_000 });
  cleanup.add(() => pool.end());
  try {
    const recoveryOnly = options.profile === "recovery-only";
    await prepareReferenceDatabase(pool, options.targetId, recoveryOnly);
    // A restored authority starts closed and is never activated by ordinary
    // startup. Matching retained receipts may resolve; absence is not proof.
    const authority = await startAuthority(pool, recoveryOnly ? "http://127.0.0.1:9" : options.powersyncEndpoint, options.signingKey, {
      targetId: options.targetId,
      ...(recoveryOnly ? { recovery: { targetId: options.targetId, clock: { now: Date.now }, policy: {
        maximumCommandValidityMs: 300_000, fullResultGraceMs: 60_000, maximumClockSkewMs: 1_000, recoveryGraceMs: 60_000,
      } } } : {}),
    });
    cleanup.add(authority.close);
    const server = await serveBrowserReference(options.assetsDirectory, authority.handleRequest, { port: options.port ?? 4173 });
    cleanup.add(server.close);
    return {
      url: server.url, session: authority.session, otherSession: authority.otherSession, noteId, otherNoteId, close,
    };
  } catch (failure) {
    try { await close(); }
    catch (cleanupFailure) {
      throw new AggregateError([failure, cleanupFailure], "Reference app startup and cleanup failed", { cause: cleanupFailure });
    }
    throw failure;
  }
}
