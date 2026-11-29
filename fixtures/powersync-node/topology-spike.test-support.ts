import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import type { Pool } from "pg";
import type { NotesAuthorityTestHandle } from "./authority.composition-contracts.ts";
import type { RenameIntent } from "./notes-command.contracts.ts";

export const endpoint = "http://127.0.0.1:8080";

export function compose(args: readonly string[]) {
  return execFileSync("docker", ["compose", ...args], {
    cwd: import.meta.dirname, encoding: "utf8", timeout: 60_000,
  }).trim();
}

export async function startSync() {
  const before = performance.now();
  compose(["start", "powersync"]);
  const end = performance.now() + 60_000;
  while (performance.now() < end) {
    try {
      const ready = await fetch(endpoint + "/probes/liveness", { signal: AbortSignal.timeout(1_000) });
      if (ready.ok) { return performance.now() - before; }
    } catch { /* Service startup is bounded and observed. */ }
    await sleep(100);
  }
  throw new Error("PowerSync startup timeout");
}

export function stats(service: string) {
  const id = compose(["ps", "--status", "running", "-q", service]);
  assert.match(id, /^[a-f0-9]{12,64}$/u);
  return execFileSync("docker", ["stats", "--no-stream", "--format", "{{.MemUsage}} | {{.CPUPerc}}", id], {
    encoding: "utf8", timeout: 20_000,
  }).trim();
}

export async function pgStorage(pool: Pool) {
  return (await pool.query<{ application_bytes: string; sync_bytes: string; retained_wal_bytes: string | null }>(
    "SELECT pg_database_size(current_database())::text AS application_bytes, pg_database_size('powersync_storage')::text AS sync_bytes, (SELECT max(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn))::text FROM pg_replication_slots WHERE database = current_database()) AS retained_wal_bytes"
  )).rows[0];
}

export async function directRead(owner: NotesAuthorityTestHandle, id: string, session = owner.session) {
  const response = await fetch(owner.api + "/spike/note?id=" + encodeURIComponent(id), {
    headers: { Authorization: "Bearer " + session }, signal: AbortSignal.timeout(5_000),
  });
  assert.equal(response.status, 200);
  const value: unknown = await response.json();
  if (value === null) { return null; }
  assert.ok(typeof value === "object" && "title" in value && "revision" in value);
  assert.equal(typeof value.title, "string");
  assert.equal(typeof value.revision, "number");
  return { title: value.title, revision: value.revision };
}

export async function directSend(owner: NotesAuthorityTestHandle, command: RenameIntent) {
  const response = await fetch(owner.api + "/rename", {
    method: "POST", headers: { Authorization: "Bearer " + owner.session, "Content-Type": "application/json" },
    body: JSON.stringify(command), signal: AbortSignal.timeout(5_000),
  });
  assert.equal(response.status, 200);
  const status: unknown = await response.json();
  return status;
}

export async function observe(predicate: () => Promise<boolean>) {
  const end = performance.now() + 30_000;
  while (performance.now() < end) {
    if (await predicate()) { return; }
    await sleep(20);
  }
  throw new Error("Measured observation timeout");
}

export function samples(values: readonly number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (fraction: number) => Math.round((sorted[Math.ceil(sorted.length * fraction) - 1] ?? 0) * 10) / 10;
  return { count: sorted.length, medianMs: at(0.5), p95Ms: at(0.95), maxMs: at(1) };
}
