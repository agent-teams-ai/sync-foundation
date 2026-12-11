import assert from "node:assert/strict";
import { join, isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createProcessExecutor, isProcessRuntimeError } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";
import type { TestContext } from "node:test";
import type { AccountReference } from "@agent-teams/identity-contracts";

const processes = createProcessExecutor(createNodeProcessAdapter());

function required(name: string): string {
  const value = process.env[name];
  assert.ok(value !== undefined && value.length > 0, "Missing disposable Identity setting: " + name);
  return value;
}

function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}

/** Only the actual producer's test process owns credential acquisition.
 * Never report its captured stdout, argv, bearer or diagnostics. */
async function producerOutput(directory: string, entry: string, args: readonly string[]) {
  try {
    const result = await processes.run({ command: process.execPath,
      args: [join(directory, ".test-build", "packages/identity/tests/features/account", entry), ...args],
      cwd: directory, timeoutMs: 40_000, strictUtf8: true });
    if (result.exitCode !== 0 || result.signal !== null) { throw new Error("Native producer process failed"); }
    return record(JSON.parse(result.stdout));
  } catch { throw new Error("Disposable Identity producer operation failed: " + entry); }
}

function launch(directory: string, command: string, args: readonly string[], name: string) {
  const cancellation = new AbortController();
  let ended = false;
  const completed = processes.run({ command, args, cwd: directory, signal: cancellation.signal,
    timeoutMs: 360_000, strictUtf8: true }).then(
      (result) => { ended = true; return { kind: "exit" as const, result }; },
      (error: unknown) => { ended = true; return { kind: "error" as const, error }; },
    );
  return {
    assertRunning() { assert.equal(ended, false, name + " must be running"); },
    async close() {
      cancellation.abort();
      const result = await completed;
      if (result.kind !== "error" || !isProcessRuntimeError(result.error) ||
          result.error.code !== "cancelled" || result.error.facts.incompleteCustody) {
        throw new Error(name + " did not finish its owned cancellation");
      }
      const exit = result.error.facts.observedExit;
      assert.ok(exit !== null && (exit.exitCode === 0 || exit.exitCode === 143 || exit.signal === "SIGTERM"),
        name + " did not complete expected native shutdown");
    },
  };
}

async function ready(url: string, assertRunning: () => void, expected: (value: Record<string, unknown>) => boolean) {
  const deadline = performance.now() + 120_000;
  while (performance.now() < deadline) {
    assertRunning();
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000), redirect: "error" });
      if (response.ok && expected(record(await response.json()))) { return; }
    } catch { /* Actual service may still be starting. */ }
    await delay(500);
  }
  throw new Error("Disposable Identity service did not become ready");
}

/** Starts only the producer's pinned native TEST services on this runner.
 * Workflow owns exact archive verification, fresh databases and realm setup. */
export async function startIdentityRuntime(t: TestContext) {
  const directory = required("SYNC_IDENTITY_PRODUCER");
  const keycloak = required("KEYCLOAK_HOME");
  const issuer = required("IDENTITY_TEST_ISSUER");
  const url = "http://127.0.0.1:18081";
  assert.ok(isAbsolute(directory) && isAbsolute(keycloak));
  assert.equal(issuer, "http://127.0.0.1:18080/realms/identity-test");
  assert.equal(required("IDENTITY_TEST_DATABASE_URL"), "postgresql://fixture:fixture@127.0.0.1:55432/identity_test");
  assert.equal(required("IDENTITY_DATABASE_URL"), required("IDENTITY_TEST_DATABASE_URL"));
  assert.equal(required("IDENTITY_TEST_MODE"), "true");
  const provider = launch(keycloak, join(keycloak, "bin/kc.sh"), ["start", "--optimized", "--import-realm"], "Keycloak");
  let service: ReturnType<typeof launch> | undefined;
  t.after(async () => {
    try {
      await service?.close();
      await assert.rejects(fetch(url + "/health/live", { signal: AbortSignal.timeout(1_000) }));
    } finally {
      await provider.close();
      await assert.rejects(fetch(issuer + "/.well-known/openid-configuration", { signal: AbortSignal.timeout(1_000) }));
    }
  });
  await ready(issuer + "/.well-known/openid-configuration", () => { provider.assertRunning(); }, (value) => value.issuer === issuer);
  const running = launch(directory, process.execPath, ["apps/server/dist/main.js"], "Identity");
  service = running;
  await ready(url + "/health/ready", () => { running.assertRunning(); }, (value) => value.ready === true);

  return {
    url,
    async credentials() {
      const value = await producerOutput(directory, "keycloak-credentials.native.js", ["second-product"]);
      if (typeof value.accessToken !== "string" || typeof value.workloadToken !== "string") {
        throw new Error("Invalid disposable credential witness");
      }
      return { human: value.accessToken, workload: value.workloadToken };
    },
    async suspend(account: Pick<AccountReference, "accountId" | "authorityIncarnation">, revision: bigint) {
      const result = await producerOutput(directory, "account-lifecycle.native.js",
        [account.accountId, account.authorityIncarnation, "suspend", String(revision)]);
      assert.equal(result.committed, true, "Actual Identity lifecycle transition committed");
    },
  };
}
