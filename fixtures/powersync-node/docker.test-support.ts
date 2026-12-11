import { createProcessExecutor } from "node-or-bun";
import type { ProcessRunResult } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";

const executor = createProcessExecutor(createNodeProcessAdapter());

/** Finite TEST Docker commands; binary engine artifacts travel through files. */
export async function runDocker(args: readonly string[]): Promise<ProcessRunResult> {
  const result = await executor.run({
    command: "docker", args, cwd: import.meta.dirname, timeoutMs: 60_000, strictUtf8: true,
  });
  if (result.exitCode !== 0 || result.signal !== null) {
    throw new Error("Fixture Docker command did not complete successfully", { cause: result });
  }
  return result;
}
