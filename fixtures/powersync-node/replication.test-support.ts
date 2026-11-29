import { setTimeout as sleep } from "node:timers/promises";

export async function eventually(predicate: () => Promise<boolean>, label: string) {
  const end = Date.now() + 90_000;
  while (Date.now() < end) {
    if (await predicate()) { return; }
    await sleep(250);
  }
  throw new Error(`Timed out: ${label}`);
}
