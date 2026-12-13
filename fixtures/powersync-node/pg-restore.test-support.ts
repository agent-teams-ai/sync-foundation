import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { runDocker } from "./docker.test-support.ts";

const connection = "postgresql://fixture:fixture@127.0.0.1:55432/";
const archiveLimit = 16 * 1024 * 1024;

type DockerText = (args: readonly string[]) => Promise<string>;
const fixtureDocker: DockerText = async (args) => (await runDocker(args)).stdout;

/** Exercise the pinned compose service's own PG tools, never a host substitute. */
async function pgTool(tool: "pg_dump" | "pg_restore", args: readonly string[], run: DockerText = fixtureDocker) {
  return run(["compose", "exec", "-T", "pg", tool, ...args]);
}

async function removeArchive(directory: string, container: string, run: DockerText, failure?: { readonly error: unknown }) {
  const results = await Promise.allSettled([
    run(["compose", "exec", "-T", "pg", "rm", "-f", "--", container]),
    rm(directory, { recursive: true, force: true }),
  ]);
  const failures: unknown[] = [];
  for (const result of results) {
    if (result.status === "rejected") { failures.push(result.reason); }
  }
  if (failures.length > 0) {
    throw new AggregateError(failure === undefined ? failures : [failure.error, ...failures],
      "Owned PG archive cleanup failed", { cause: failure === undefined ? failures[0] : failure.error });
  }
}

/** Keep exact custom-format bytes outside the finite process text contract. */
async function withArchiveFile<T>(run: DockerText, action: (local: string, container: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "sync-pg-archive-"));
  const local = join(directory, "snapshot.dump");
  const container = "/tmp/sync-pg-archive-" + randomUUID() + ".dump";
  let failure: { readonly error: unknown } | undefined;
  try { return await action(local, container); }
  catch (error) { failure = { error }; throw error; }
  finally { await removeArchive(directory, container, run, failure); }
}

export async function dumpPgArchive(database: string, schemaOnly = false, run: DockerText = fixtureDocker) {
  return withArchiveFile(run, async (local, container) => {
    await pgTool("pg_dump", [
      "--username=fixture", "--format=custom", "--no-owner", "--no-acl",
      "--no-publications", "--no-subscriptions", "--dbname=" + database, "--file=" + container,
      ...(schemaOnly ? ["--schema-only"] : []),
    ], run);
    await run(["compose", "cp", "pg:" + container, local]);
    assert.ok((await stat(local)).size <= archiveLimit, "PG archive exceeds the 16 MiB qualification bound");
    const archive = await readFile(local);
    assert.ok(archive.byteLength <= archiveLimit, "PG archive exceeds the 16 MiB qualification bound");
    assert.equal(archive.subarray(0, 5).toString("ascii"), "PGDMP", "a real custom-format engine archive is required");
    return archive;
  });
}

export async function restorePgArchive(database: string, archive: Uint8Array, run: DockerText = fixtureDocker) {
  assert.ok(archive.byteLength <= archiveLimit, "PG archive exceeds the 16 MiB qualification bound");
  await withArchiveFile(run, async (local, container) => {
    await writeFile(local, archive, { flag: "wx" });
    await run(["compose", "cp", local, "pg:" + container]);
    // A fresh owned destination needs no --clean or --create and cannot overwrite
    // the fixture's shared database. Any restore error fails the journey.
    await pgTool("pg_restore", [
      "--username=fixture", "--dbname=" + database, "--no-owner", "--no-acl",
      "--single-transaction", "--exit-on-error", container,
    ], run);
  });
}

/** Two isolated databases for the actual owner snapshot/restore journey. */
export async function createPgRestoreFixture() {
  const suffix = randomUUID().replaceAll("-", "");
  const sourceName = "notes_restore_source_" + suffix;
  const restoredName = "notes_restore_copy_" + suffix;
  const admin = new Pool({ connectionString: connection + "fixture" });
  const created: string[] = [];
  const pools = new Set<Pool>();
  let cleanup: Promise<void> | undefined;

  async function stopPool(pool: Pool) {
    if (!pools.has(pool)) { return; }
    await pool.end();
    pools.delete(pool);
  }

  async function dispose() {
    const failures: unknown[] = [];
    for (const pool of pools) {
      try { await stopPool(pool); } catch (error) { failures.push(error); }
    }
    for (const name of created) {
      try { await admin.query('DROP DATABASE "' + name + '" WITH (FORCE)'); }
      catch (error) { failures.push(error); }
    }
    try { await admin.end(); } catch (error) { failures.push(error); }
    if (failures.length > 0) { throw new AggregateError(failures, "Owned PG restore fixture cleanup failed"); }
  }

  const close = () => cleanup ??= dispose();
  try {
    for (const name of [sourceName, restoredName]) {
      assert.match(name, /^notes_restore_(source|copy)_[0-9a-f]{32}$/u);
      await admin.query('CREATE DATABASE "' + name + '" TEMPLATE template0');
      created.push(name);
    }
    // The actual fixture schema is observed through the engine. Do not maintain
    // another SQL schema or copy table rows to simulate an owner restore.
    await restorePgArchive(sourceName, await dumpPgArchive("fixture", true));
    const source = new Pool({ connectionString: connection + sourceName });
    const restored = new Pool({ connectionString: connection + restoredName });
    pools.add(source);
    pools.add(restored);
    const version = await admin.query<{ server_version: string }>("SHOW server_version");
    return {
      source,
      restored,
      sourceName,
      restoredName,
      versions: {
        server: version.rows[0]?.server_version,
        dump: (await pgTool("pg_dump", ["--version"])).trim(),
        restore: (await pgTool("pg_restore", ["--version"])).trim(),
      },
      snapshot: () => dumpPgArchive(sourceName),
      restore: (archive: Uint8Array) => restorePgArchive(restoredName, archive),
      stopSource: () => stopPool(source),
      close,
    };
  } catch (failure) {
    try { await close(); }
    catch (cleanupFailure) {
      throw new AggregateError([failure, cleanupFailure], "PG restore fixture preparation failed", { cause: cleanupFailure });
    }
    throw failure;
  }
}
