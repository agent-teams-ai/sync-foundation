import { createProcessExecutor, isProcessRuntimeError } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";

const processes = createProcessExecutor(createNodeProcessAdapter());

interface ToolOptions {
  readonly cwd: string;
  readonly environment?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
  readonly report?: boolean;
}

function report(output: { readonly stdout: string; readonly stderr: string }): void {
  process.stdout.write(output.stdout);
  process.stderr.write(output.stderr);
}

/** Qualification command policy; the shared executor owns process lifecycle. */
export async function runTool(command: string, args: readonly string[], options: ToolOptions): Promise<string> {
  const environment = options.environment === undefined ? undefined : Object.fromEntries(
    Object.entries(options.environment).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  const result = await processes.run({
    command, args, cwd: options.cwd, timeoutMs: options.timeoutMs ?? 60_000, strictUtf8: true,
    ...(environment === undefined ? {} : { environment }),
  }).catch((error: unknown) => {
    if (isProcessRuntimeError(error) && error.output !== null) { report(error.output); }
    throw error;
  });
  const failed = result.exitCode !== 0 || result.signal !== null;
  if (options.report === true || failed) { report(result); }
  if (failed) {
    throw new Error(command + " failed: exit=" + String(result.exitCode) + ", signal=" + String(result.signal));
  }
  return result.stdout;
}
