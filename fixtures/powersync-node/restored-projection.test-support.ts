import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { startAuthority } from "./authority.ts";
import type { NotesAuthorityOptions } from "./authority.composition-contracts.ts";
import { openClient } from "./client.ts";
import { runDocker } from "./docker.test-support.ts";
import { connector } from "./notes.ts";
import type { createPgRestoreFixture } from "./pg-restore.test-support.ts";
import { eventually, flowEvidence } from "./replication.test-support.ts";

type RestoredStore = Awaited<ReturnType<typeof createPgRestoreFixture>>;
type Cleanup = (() => Promise<void>)[];

const endpoint = "http://127.0.0.1:18080";
const image = "journeyapps/powersync-service@sha256:4c6c2c4312e7339206dfbc5cc385ae2a6e29e2908fa0b2a2d669f07f3c959635";

async function fixtureNetwork() {
  const pg = (await runDocker(["compose", "ps", "-q", "pg"])).stdout.trim();
  assert.match(pg, /^[0-9a-f]{12,64}$/u, "one owned running fixture PostgreSQL container");
  const network = (await runDocker(["inspect", "--format", "{{range $name, $value := .NetworkSettings.Networks}}{{$name}}{{end}}", pg])).stdout.trim();
  assert.match(network, /^[a-z0-9][a-z0-9_-]*_default$/u, "one fixture compose network");
  return network;
}

async function startFreshProjectionService(store: RestoredStore, directory: string, cleanup: Cleanup) {
  assert.equal(process.env.PS_IMAGE, image, "use the same immutable image as the main qualification");
  assert.match(store.restoredName, /^notes_restore_copy_[0-9a-f]{32}$/u);
  const storage = store.restoredName + "_sync";
  // Both names are fixture-generated, validated, isolated databases. The
  // existing production-like stream/storage and source DB are never reset.
  await store.restored.query('CREATE DATABASE "' + storage + '" TEMPLATE template0');
  cleanup.push(async () => { await store.restored.query('DROP DATABASE "' + storage + '" WITH (FORCE)'); });
  await store.restored.query("CREATE PUBLICATION powersync FOR TABLE notes");
  const config = await readFile(join(import.meta.dirname, "service.yaml"), "utf8");
  const replaced = config.replace("@pg:5432/fixture\n", "@pg:5432/" + store.restoredName + "\n")
    .replace("@pg:5432/powersync_storage\n", "@pg:5432/" + storage + "\n")
    .replace("audience:\n    - !env PS_ENDPOINT", 'audience: ["' + endpoint + '"]');
  assert.ok(replaced.includes("@pg:5432/" + store.restoredName + "\n") && replaced.includes("@pg:5432/" + storage + "\n"));
  assert.ok(replaced.includes('["' + endpoint + '"]'), "the TEST JWT audience binds the new service");
  const path = join(directory, "service.yaml");
  await writeFile(path, replaced);
  const id = (await runDocker(["create", "--pull", "never", "--name", "sync-restore-" + randomUUID(),
    "--network", await fixtureNetwork(), "--publish", "127.0.0.1:18080:8080",
    "--env", "POWERSYNC_CONFIG_PATH=/config/service.yaml", "--env", "PS_CLIENT_AUTH_KEY",
    "--mount", "type=bind,source=" + path + ",target=/config/service.yaml,readonly",
    "--mount", "type=bind,source=" + join(import.meta.dirname, "sync-config.yaml") + ",target=/config/sync-config.yaml,readonly",
    image, "start", "-r", "unified"])).stdout.trim();
  assert.match(id, /^[0-9a-f]{64}$/u);
  cleanup.push(async () => { await runDocker(["rm", "-f", id]); });
  await runDocker(["start", id]);
  try {
    await eventually(async () => {
      try { return (await fetch(endpoint + "/probes/liveness", { signal: AbortSignal.timeout(2_000) })).ok; }
      catch { return false; }
    }, "fresh restored PowerSync liveness");
  } catch (error) {
    try {
      const logs = await runDocker(["logs", "--tail", "80", id]);
      process.stderr.write(logs.stdout + logs.stderr);
    } catch (diagnosticFailure) {
      throw new AggregateError([error, diagnosticFailure], "Restored projection liveness and diagnostics failed", { cause: diagnosticFailure });
    }
    throw error;
  }
}

async function cleanReadReplica(directory: string, name: string, api: string, session: string, cleanup: Cleanup) {
  const database = await openClient(join(directory, name + ".sqlite"));
  cleanup.push(() => database.close());
  assert.equal(await database.getNextCrudTransaction(), null);
  assert.deepEqual(await database.getAll("SELECT id FROM notes"), []);
  const transport = connector(api, session);
  await database.connect({
    fetchCredentials: () => transport.fetchCredentials(),
    async uploadData() {
      // This new projection has no command admission API. Even an unexpected
      // native upload cannot forward a command or create a business effect.
      assert.equal(await database.getNextCrudTransaction(), null, "read-only restore projection cannot upload");
    },
  });
  return database;
}

/** A separate, newly provisioned read-only projection from actual restored PG.
 * No rebinding or mutation of the old held native store is performed. */
export async function qualifyRestoredProjection(t: TestContext, store: RestoredStore,
  input: { readonly signingKey: Uint8Array; readonly authority: NotesAuthorityOptions; readonly snapshotSha256: string }, cleanup: Cleanup) {
  const directory = await mkdtemp(join(tmpdir(), "sync-restored-projection-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const hidden = randomUUID();
  const added = randomUUID();
  await store.restored.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-other', 'foreign restore row', 1)", [hidden]);
  const expected = (await store.restored.query<{ id: string; title: string; revision: number }>(
    "SELECT id, title, revision FROM notes WHERE owner_id = 'fixture-owner' ORDER BY id")).rows;
  assert.ok(expected.length > 0);
  const started = performance.now();
  await startFreshProjectionService(store, directory, cleanup);
  const owner = await startAuthority(store.restored, endpoint, input.signingKey, input.authority);
  cleanup.push(() => owner.close());
  const a = await cleanReadReplica(directory, "restored-owner", owner.api, owner.session, cleanup);
  const b = await cleanReadReplica(directory, "restored-other", owner.api, owner.otherSession, cleanup);
  await eventually(async () => {
    const ownerRows = await a.getAll("SELECT id, title, revision FROM notes ORDER BY id");
    const otherRows = await b.getAll("SELECT id, title, revision FROM notes ORDER BY id");
    return JSON.stringify(ownerRows) === JSON.stringify(expected) &&
      JSON.stringify(otherRows) === JSON.stringify([{ id: hidden, title: "foreign restore row", revision: 1 }]);
  }, "fresh actual restored streams converge with independent account scopes");
  await store.restored.query("INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'post-restore change', 1)", [added]);
  await eventually(async () => (await a.getAll("SELECT id FROM notes WHERE id = ?", [added])).length === 1,
    "post-restore logical replication observes insert");
  await store.restored.query("DELETE FROM notes WHERE id = $1", [added]);
  await eventually(async () => (await a.getAll("SELECT id FROM notes WHERE id = ?", [added])).length === 0,
    "post-restore logical replication observes deletion");
  assert.deepEqual(await a.getAll("SELECT id, title, revision FROM notes ORDER BY id"), expected);
  assert.deepEqual(await b.getAll("SELECT id, title, revision FROM notes ORDER BY id"), [{ id: hidden, title: "foreign restore row", revision: 1 }]);
  assert.equal(await a.getNextCrudTransaction(), null);
  assert.equal(await b.getNextCrudTransaction(), null);
  assert.equal(owner.attempts.size, 0);
  await flowEvidence(t, "restored-fresh-projection", {
    restoredDatabase: store.restoredName, snapshotSha256: input.snapshotSha256,
    profile: "fresh-read-only", ownerRows: expected.length, foreignRows: 1,
    actualPostRestoreInsertAndDelete: true, forwardedCommands: 0, image, elapsedMs: Math.round(performance.now() - started),
    oldQueueRebound: false, automaticContinuity: false,
  });
}
