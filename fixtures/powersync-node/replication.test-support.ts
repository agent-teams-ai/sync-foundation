import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

export async function eventually(predicate: () => Promise<boolean>, label: string) {
  const end = Date.now() + 90_000;
  while (Date.now() < end) {
    if (await predicate()) { return; }
    await sleep(250);
  }
  throw new Error(`Timed out: ${label}`);
}

export async function flowEvidence(t: TestContext, name: string, facts: Record<string, unknown>) {
  const receipt = { qualification: name, sourceRevision: process.env.SYNC_QUALIFICATION_SOURCE_SHA ?? null, ...facts };
  t.diagnostic(JSON.stringify(receipt));
  const output = process.env.SYNC_QUALIFICATION_OUTPUT;
  if (output !== undefined) {
    await mkdir(output, { recursive: true });
    await writeFile(join(output, name + ".json"), JSON.stringify(receipt, null, 2) + "\n");
  }
}
