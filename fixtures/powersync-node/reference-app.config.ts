import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";

type Ports = { port: number; postgresPort: number; powersyncPort: number };

export interface ReferenceAppConfig extends Readonly<Ports> {
  readonly format: 1;
  readonly projectName: string;
  readonly targetId: string;
  readonly signingKey: string;
}

const configFile = "reference-app.json";
const fields = ["format", "projectName", "targetId", "port", "postgresPort", "powersyncPort", "signingKey"];
const portOptions = new Map([
  ["--port", "port"], ["--postgres-port", "postgresPort"], ["--powersync-port", "powersyncPort"],
] as const);

function port(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1024 || value > 65535) {
    throw new Error("Example ports must be integers from 1024 through 65535");
  }
  return value;
}

async function projectName(directory: string): Promise<string> {
  return "sync-notes-" + createHash("sha256").update(await realpath(directory)).digest("hex").slice(0, 16);
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) { throw new Error("Expected an example configuration object"); }
  return Object.fromEntries(Object.entries(value));
}

function configured(input: unknown, project: string): ReferenceAppConfig {
  const value = record(input);
  if (Object.keys(value).length !== fields.length || !fields.every((key) => Object.hasOwn(value, key)) ||
      value.format !== 1 || value.projectName !== project || typeof value.targetId !== "string" ||
      !/^reference-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value.targetId) ||
      typeof value.signingKey !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(value.signingKey)) {
    throw new Error("Invalid example configuration; preserve the original Target and service data");
  }
  const ports = { port: port(value.port), postgresPort: port(value.postgresPort), powersyncPort: port(value.powersyncPort) };
  if (new Set(Object.values(ports)).size !== 3) { throw new Error("The example requires three distinct loopback ports"); }
  return { format: 1, projectName: project, targetId: value.targetId, signingKey: value.signingKey, ...ports };
}

export async function readReferenceAppConfig(directory: string): Promise<ReferenceAppConfig> {
  let text: string;
  try { text = await readFile(join(directory, ".local", configFile), "utf8"); }
  catch (failure) { throw new Error("Run pnpm setup:local before using the example", { cause: failure }); }
  const value: unknown = JSON.parse(text);
  return configured(value, await projectName(directory));
}

function requestedPorts(args: readonly string[]): Partial<Ports> {
  let result: Partial<Ports> = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    const key = [...portOptions].find(([candidate]) => candidate === flag)?.[1];
    if (key === undefined || value === undefined || !/^\d+$/u.test(value) || Object.hasOwn(result, key)) {
      throw new Error("Use init [--port N] [--postgres-port N] [--powersync-port N], with each flag at most once");
    }
    result = { ...result, [key]: port(Number(value)) };
  }
  return result;
}

/** A stable Target belongs to this local reference, never inferred from SQLite absence. */
export async function initializeReferenceApp(directory: string, args: readonly string[]): Promise<ReferenceAppConfig> {
  const requested = requestedPorts(args);
  const local = join(directory, ".local");
  await mkdir(local, { recursive: true, mode: 0o700 });
  const project = await projectName(directory);
  const candidate = configured({
    format: 1, projectName: project, targetId: "reference-" + randomUUID(),
    signingKey: randomBytes(32).toString("base64url"), port: 4174, postgresPort: 55433, powersyncPort: 8081, ...requested,
  }, project);
  try {
    await writeFile(join(local, configFile), JSON.stringify(candidate, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    return candidate;
  } catch (failure) {
    if (!(failure instanceof Error && "code" in failure && failure.code === "EEXIST")) { throw failure; }
  }
  const existing = await readReferenceAppConfig(directory);
  if (Object.entries(requested).some(([key, value]) => existing[key as keyof Ports] !== value)) {
    throw new Error("Existing example ports differ; setup did not overwrite its configuration or data");
  }
  return existing;
}

export async function referenceServiceEnvironment(directory: string, config: ReferenceAppConfig): Promise<Record<string, string>> {
  const value: unknown = JSON.parse(await readFile(join(directory, "service-pin.json"), "utf8"));
  if (typeof value !== "object" || value === null || !("format" in value) || value.format !== 1 ||
      !("powersync" in value) || typeof value.powersync !== "string" ||
      !/^journeyapps\/powersync-service@sha256:[0-9a-f]{64}$/u.test(value.powersync)) {
    throw new Error("The qualified immutable PowerSync image is missing");
  }
  return {
    ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)),
    PS_IMAGE: value.powersync, PS_CLIENT_AUTH_KEY: config.signingKey,
    SYNC_PG_PORT: String(config.postgresPort), SYNC_PS_PORT: String(config.powersyncPort),
    PS_ENDPOINT: "http://127.0.0.1:" + String(config.powersyncPort),
  };
}

export function referenceComposeArgs(config: ReferenceAppConfig): readonly string[] {
  return ["compose", "--project-name", config.projectName, "--file", "compose.yaml", "--file", "reference-app.compose.yaml"];
}
