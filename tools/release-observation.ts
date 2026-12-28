import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, readlink, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import type {
  FileChange, FileLeaf, InputBinding, Json, JsonRecord, ManifestSnapshot,
  ObservedCandidate, PermittedChange, PlannedRelease, ReleaseIntent, WorkspacePackage,
} from "@agent-teams/release-checks";
import { runTool } from "./process.ts";

export interface CapturedFile {
  readonly bytes: Uint8Array;
  readonly leaf: FileLeaf;
}
export type CapturedTree = ReadonlyMap<string, CapturedFile>;
export interface SourceObservation {
  readonly head: string;
  readonly status: string;
  readonly tree: CapturedTree;
}

export const sdkName = "@agent-teams/sync-foundation";
export const fixtureName = "@agent-teams/sync-powersync-qualification";
export const sdkRoot = "packages/sync-foundation";
export const contractsRoot = "packages/sync-contracts";
export const contractsName = "@agent-teams/sync-contracts";
export const fixtureRoot = "fixtures/powersync-node";
const androidRoot = "qualification/android-connected";
const androidManifest = androidRoot + "/package.json";
export const manifestPaths = [
  "package.json", sdkRoot + "/package.json", contractsRoot + "/package.json", fixtureRoot + "/package.json",
  androidManifest,
] as const;
export const intentId = "sync-sdk-release-qualification";
export const intentPath = ".changeset/" + intentId + ".md";
export const intentSummary = "Qualify the Sync Foundation SDK release and portable contract boundary.";
export const configPath = ".changeset/config.json";

export function digest(bytes: string | Uint8Array): string {
  return "sha256:" + createHash("sha256").update(bytes).digest("hex");
}

function jsonValue(value: unknown): Json {
  if (value === null || typeof value === "string" || typeof value === "boolean") { return value; }
  if (typeof value === "number") { assert.ok(Number.isFinite(value)); return value; }
  if (Array.isArray(value)) { return value.map((entry: unknown) => jsonValue(entry)); }
  assert.ok(typeof value === "object");
  return Object.fromEntries(Object.entries(value).map(([key, entry]: [string, unknown]) => [key, jsonValue(entry)]));
}

export function object(value: Json): JsonRecord {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}

export function parseObject(bytes: Uint8Array): JsonRecord {
  const value: unknown = JSON.parse(Buffer.from(bytes).toString("utf8"));
  return object(jsonValue(value));
}

export function string(value: Json | undefined): string {
  assert.ok(typeof value === "string" && value.length > 0);
  return value;
}

function array(value: Json | undefined): readonly Json[] {
  assert.ok(Array.isArray(value));
  return value.map((entry: unknown) => jsonValue(entry));
}

export async function git(directory: string, environment: NodeJS.ProcessEnv, args: readonly string[]): Promise<string> {
  return runTool("git", args, { cwd: directory, environment, timeoutMs: 60_000 });
}

/** The official CLI's Git subprocesses receive this same isolated environment. */
export async function isolatedEnvironment(control: string): Promise<NodeJS.ProcessEnv> {
  const emptyConfig = join(control, "empty-git-config");
  const emptyDirectory = join(control, "empty-git-support");
  await writeFile(emptyConfig, "");
  await mkdir(emptyDirectory);
  const environment = { ...process.env };
  for (const key of Object.keys(environment)) {
    if (key.startsWith("GIT_") || key === "NODE_OPTIONS" || key === "NODE_PATH") { delete environment[key]; }
  }
  return {
    ...environment, GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_SYSTEM: emptyConfig,
    GIT_CONFIG_NOSYSTEM: "1", GIT_TEMPLATE_DIR: emptyDirectory, NODE_DISABLE_COMPILE_CACHE: "1",
    GIT_CONFIG_COUNT: "3",
    GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: emptyDirectory,
    GIT_CONFIG_KEY_1: "commit.gpgsign", GIT_CONFIG_VALUE_1: "false",
    GIT_CONFIG_KEY_2: "tag.gpgsign", GIT_CONFIG_VALUE_2: "false",
    GIT_AUTHOR_NAME: "Private release TEST fixture", GIT_COMMITTER_NAME: "Private release TEST fixture",
    GIT_AUTHOR_EMAIL: "private-release-test@example.invalid", GIT_COMMITTER_EMAIL: "private-release-test@example.invalid",
    GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z",
  };
}

async function captureFile(directory: string, path: string): Promise<CapturedFile> {
  const absolute = join(directory, path);
  const stat = await lstat(absolute);
  if (stat.isSymbolicLink()) {
    const bytes = await readlink(absolute, { encoding: "buffer" });
    return { bytes, leaf: { type: "symlink", mode: "120000", digest: digest(bytes) } };
  }
  assert.ok(stat.isFile(), "release observations admit ordinary files or symlinks only: " + path);
  const bytes = await readFile(absolute);
  return { bytes, leaf: { type: "file", mode: (stat.mode & 0o111) === 0 ? "100644" : "100755", digest: digest(bytes) } };
}

export async function sourceObservation(directory: string, environment: NodeJS.ProcessEnv): Promise<SourceObservation> {
  const head = (await git(directory, environment, ["rev-parse", "HEAD"])).trim();
  assert.match(head, /^[0-9a-f]{40}$/u);
  const status = await git(directory, environment, ["status", "--porcelain=v1", "--untracked-files=all"]);
  const paths = [...new Set((await git(directory, environment, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"])).split("\0").filter(Boolean))].toSorted();
  const tree = new Map<string, CapturedFile>();
  for (const path of paths) { tree.set(path, await captureFile(directory, path)); }
  return { head, status, tree };
}

/** Enumerate all candidate leaves; ignore only the fixture's own Git metadata. */
export async function candidateTree(directory: string, prefix = ""): Promise<CapturedTree> {
  const result = new Map<string, CapturedFile>();
  const names = (await readdir(join(directory, prefix))).toSorted();
  for (const name of names) {
    if (prefix === "" && name === ".git") { continue; }
    const path = prefix === "" ? name : prefix + "/" + name;
    const stat = await lstat(join(directory, path));
    if (stat.isDirectory() && !stat.isSymbolicLink()) {
      for (const [child, value] of await candidateTree(directory, path)) { result.set(child, value); }
    } else { result.set(path, await captureFile(directory, path)); }
  }
  return result;
}

/** Re-read before facts from the unchanged actual temporary Git commit. */
export async function committedTree(directory: string, environment: NodeJS.ProcessEnv): Promise<CapturedTree> {
  const commit = (await git(directory, environment, ["rev-parse", "HEAD"])).trim();
  assert.match(commit, /^[0-9a-f]{40}$/u);
  const entries = (await git(directory, environment, ["ls-tree", "-rz", "--full-tree", commit])).split("\0").filter(Boolean);
  const control = await mkdtemp(join(tmpdir(), "sync-committed-tree-"));
  try {
    const exported = join(control, "tree");
    await mkdir(exported);
    const isolatedIndex = { ...environment, GIT_INDEX_FILE: join(control, "index") };
    await git(directory, isolatedIndex, ["read-tree", commit]);
    await git(directory, isolatedIndex, ["-c", "core.autocrlf=false", "--work-tree=" + exported,
      "checkout-index", "--all", "--prefix=" + exported + sep]);
    const result = new Map<string, CapturedFile>();
    for (const entry of entries) {
      const split = entry.indexOf("\t");
      assert.ok(split > 0);
      const header = entry.slice(0, split).split(" ");
      const path = entry.slice(split + 1);
      const mode = header[0];
      assert.equal(header[1], "blob");
      assert.ok(mode === "100644" || mode === "100755" || mode === "120000");
      const stat = await lstat(join(exported, path));
      assert.ok(stat.size <= 16 * 1024 * 1024, "committed leaf exceeds the qualification byte limit");
      const file = await captureFile(exported, path);
      assert.equal(file.leaf.mode, mode, "export preserves the actual committed file kind and mode");
      const blob = createHash("sha1").update("blob " + file.bytes.byteLength + "\0").update(file.bytes).digest("hex");
      assert.equal(blob, header[2], "exported bytes must match the actual committed Git blob: " + path);
      result.set(path, file);
    }
    return result;
  } finally {
    await rm(control, { recursive: true, force: true });
  }
}

export function treeIdentity(tree: CapturedTree): readonly (readonly [string, FileLeaf])[] {
  return [...tree.keys()].toSorted().map((path) => [path, requiredFile(tree, path).leaf] as const);
}

export function treeDigest(tree: CapturedTree): string { return digest(JSON.stringify(treeIdentity(tree))); }

export function requiredFile(tree: CapturedTree, path: string): CapturedFile {
  const file = tree.get(path);
  assert.ok(file !== undefined, "missing observed file: " + path);
  return file;
}

export async function copyInputs(source: CapturedTree, candidate: string): Promise<void> {
  const changelogs = [sdkRoot, fixtureRoot].map((root) => root + "/CHANGELOG.md").filter((path) => source.has(path));
  for (const path of [...manifestPaths, "pnpm-workspace.yaml", "pnpm-lock.yaml", ...changelogs]) {
    const file = requiredFile(source, path);
    assert.equal(file.leaf.type, "file");
    await mkdir(dirname(join(candidate, path)), { recursive: true });
    await writeFile(join(candidate, path), file.bytes);
    await chmod(join(candidate, path), file.leaf.mode === "100755" ? 0o755 : 0o644);
  }
}

export function manifest(tree: CapturedTree, path: string): ManifestSnapshot {
  const file = requiredFile(tree, path);
  assert.equal(file.leaf.type, "file");
  assert.equal(file.leaf.mode, "100644");
  return { file: file.leaf, semantic: parseObject(file.bytes) };
}

export function inventory(tree: CapturedTree): readonly WorkspacePackage[] {
  const paths = [...tree.keys()].filter((path) => path === "package.json" || path.endsWith("/package.json")).toSorted();
  assert.deepEqual(paths, [...manifestPaths].toSorted(), "all actual source package manifests must be classified");
  return paths.map((path): WorkspacePackage => {
    const before = manifest(tree, path);
    const name = string(before.semantic.name);
    const root = dirname(path);
    if (path === androidManifest) {
      // The disposable Android authoring fixture is outside the Changesets workspace.
      assert.equal(name, "ReactNativeBarebones");
      assert.equal(before.semantic.private, true);
      assert.equal(before.semantic.version, "0.0.1");
      return { name, root, manifestPath: path, classification: "private", versioning: "unversioned", before };
    }
    const expected = root === "." ? "@agent-teams/sync-foundation-workspace" : root === sdkRoot ? sdkName : root === contractsRoot ? contractsName : fixtureName;
    assert.equal(name, expected);
    const publicSdk = root === sdkRoot;
    assert.equal(before.semantic.private, !publicSdk);
    if (publicSdk) {
      assert.match(string(before.semantic.version), /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u, "SDK qualification expects a stable 0.x release");
    } else {
      assert.equal(before.semantic.version, "0.0.0");
    }
    return { name, root, manifestPath: path, classification: publicSdk ? "public" : "private", versioning: root === "." ? "unversioned" : "versioned", before };
  });
}

export function intention(tree: CapturedTree): ReleaseIntent {
  const file = requiredFile(tree, intentPath);
  assert.equal(file.leaf.type, "file");
  assert.equal(file.leaf.mode, "100644");
  assert.equal(Buffer.from(file.bytes).toString("utf8"), '---\n"' + sdkName + '": minor\n---\n\n' + intentSummary + "\n");
  return { id: intentId, path: intentPath, digest: file.leaf.digest, participation: "pending",
    requests: [{ packageName: sdkName, type: "minor" }] };
}

export function officialReleases(bytes: Uint8Array, packages: readonly WorkspacePackage[]): readonly PlannedRelease[] {
  const plan = parseObject(bytes);
  const changesets = array(plan.changesets).map(object);
  assert.equal(changesets.length, 1);
  const changeset = changesets[0];
  assert.ok(changeset !== undefined);
  assert.equal(changeset.id, intentId);
  assert.equal(changeset.summary, intentSummary);
  assert.deepEqual(changeset.releases, [{ name: sdkName, type: "minor" }]);
  const releases = array(plan.releases).map((entry): PlannedRelease => {
    const release = object(entry);
    const name = string(release.name);
    const pkg = packages.find((value) => value.name === name);
    assert.ok(pkg !== undefined);
    const type = release.type;
    assert.ok(type === "major" || type === "minor" || type === "patch" || type === "none");
    return { packageName: name, manifestPath: pkg.manifestPath, type,
      oldVersion: string(release.oldVersion), newVersion: string(release.newVersion),
      intentIds: array(release.changesets).map(string) };
  });
  assert.deepEqual(releases.map((release) => release.packageName).toSorted(), [sdkName, fixtureName].toSorted());
  return releases;
}

export function observedCandidate(
  before: CapturedTree, after: CapturedTree, binding: InputBinding, permissions: readonly PermittedChange[],
): ObservedCandidate {
  const paths = [...new Set([...before.keys(), ...after.keys()])].toSorted();
  const diff: FileChange[] = [];
  for (const path of paths) {
    const prior = before.get(path)?.leaf ?? null;
    const next = after.get(path)?.leaf ?? null;
    if (JSON.stringify(prior) === JSON.stringify(next)) { continue; }
    diff.push({ path, classification: permissions.find((permission) => permission.path === path)?.classification ?? "unclassified-output",
      kind: prior === null ? "added" : next === null ? "deleted" : "modified", before: prior, after: next });
  }
  const manifestFiles = paths.filter((path) => path === "package.json" || path.endsWith("/package.json"));
  const originalIntent = intention(before);
  return {
    binding, candidateIdentity: treeDigest(after),
    manifests: manifestFiles.map((path) => ({ manifestPath: path,
      before: before.has(path) ? manifest(before, path) : null, after: after.has(path) ? manifest(after, path) : null })),
    consumptions: after.has(intentPath) ? [] : [{ intentId: originalIntent.id, digest: originalIntent.digest, effect: { kind: "remove" } }],
    diff,
  };
}
