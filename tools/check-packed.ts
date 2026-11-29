import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { parse, stringify } from "yaml";

const sdk = "@agent-teams/sync-foundation";
const fixturePath = "fixtures/powersync-node";
const workspace = resolve(import.meta.dirname, "..");
const storePath = execFileSync("pnpm", ["store", "path"], { cwd: workspace, encoding: "utf8" }).trim();
const services = process.argv.slice(2);
assert.ok(services.length === 0 || (services.length === 1 && services[0] === "--services"));
const sourceRevision = process.env.SYNC_QUALIFICATION_SOURCE_SHA;
if (sourceRevision !== undefined) {
  assert.match(sourceRevision, /^[0-9a-f]{40}$/u);
  assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: workspace, encoding: "utf8" }).trim(), sourceRevision);
}

function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}

function without(data: Record<string, unknown>, keys: readonly string[]) {
  return Object.fromEntries(Object.entries(data).filter(([key]) => !keys.includes(key)));
}

function digest(bytes: Uint8Array, algorithm = "sha256") {
  return createHash(algorithm).update(bytes).digest(algorithm === "sha256" ? "hex" : "base64");
}

async function lockAt(directory: string) {
  const value: unknown = parse(await readFile(join(directory, "pnpm-lock.yaml"), "utf8"));
  return record(value);
}

function preserveRegistryGraph(original: Record<string, unknown>, installed: Record<string, unknown>, archive: Uint8Array) {
  assert.deepEqual(without(installed, ["importers", "packages", "snapshots"]), without(original, ["importers", "packages", "snapshots"]));
  for (const section of ["packages", "snapshots"]) {
    const before = record(original[section]);
    const after = record(installed[section]);
    const additions = Object.keys(after).filter((key) => key.startsWith(sdk + "@file:"));
    assert.equal(additions.length, 1, "only the installed SDK artifact is added to each locked graph");
    assert.deepEqual(without(after, additions), before, "registry versions, integrity and dependency edges must stay locked");
    if (section === "packages") {
      const key = additions[0];
      assert.ok(key !== undefined);
      assert.equal(record(record(after[key]).resolution).integrity, "sha512-" + digest(archive, "sha512"));
    }
  }
  const before = record(original.importers);
  const after = record(installed.importers);
  assert.deepEqual(Object.keys(after).toSorted(), [".", fixturePath]);
  assert.deepEqual(after["."], before["."]);
  const oldFixture = record(before[fixturePath]);
  const newFixture = record(after[fixturePath]);
  assert.deepEqual(without(newFixture, ["dependencies"]), without(oldFixture, ["dependencies"]));
  assert.deepEqual(without(record(newFixture.dependencies), [sdk]), without(record(oldFixture.dependencies), [sdk]));
}

async function fileDigests(directory: string, prefix = ""): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
    const path = join(prefix, entry.name);
    assert.ok(!entry.isSymbolicLink(), "installed SDK files must not redirect into the source checkout");
    if (entry.isDirectory()) {
      Object.assign(result, await fileDigests(directory, path));
    } else {
      assert.ok(entry.isFile());
      result[path] = digest(await readFile(join(directory, path)));
    }
  }
  return result;
}

function run(directory: string, args: readonly string[]) {
  execFileSync("pnpm", args, { cwd: directory, stdio: "inherit" });
}

async function installedHosts(root: string, archivePath: string, archiveBytes: Uint8Array) {
  const host = join(root, "hosts");
  const fixture = join(host, fixturePath);
  const fixtureInputs: Record<string, string> = {};
  await mkdir(fixture, { recursive: true });
  // Preserve the selected tools, lock and native-build policy. Only test-Host
  // source is copied; the SDK has no source/workspace package in this installation.
  for (const file of ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.base.json"]) {
    await cp(join(workspace, file), join(host, file));
  }
  for (const entry of await readdir(join(workspace, fixturePath), { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".cache") { continue; }
    assert.ok(entry.isFile(), "the qualification Host inventory contains only ordinary source/config files");
    fixtureInputs[entry.name] = digest(await readFile(join(workspace, fixturePath, entry.name)));
    await cp(join(workspace, fixturePath, entry.name), join(fixture, entry.name));
  }
  const value: unknown = JSON.parse(await readFile(join(fixture, "package.json"), "utf8"));
  const manifest = record(value);
  const dependencies = record(manifest.dependencies);
  assert.equal(dependencies[sdk], "workspace:*");
  manifest.dependencies = { ...dependencies, [sdk]: "file:" + archivePath };
  await writeFile(join(fixture, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  const original = await lockAt(workspace);
  const configuration: unknown = parse(await readFile(join(workspace, "pnpm-workspace.yaml"), "utf8"));
  const patches = record(record(configuration).patchedDependencies ?? {});
  assert.deepEqual(Object.keys(patches).toSorted(), Object.keys(record(original.patchedDependencies ?? {})).toSorted(),
    "declared patch paths and native locked patch identities must agree");
  const dependencyPatchInputs: Record<string, string> = {};
  for (const path of Object.values(patches)) {
    assert.ok(typeof path === "string" && path.startsWith("patches/") && !path.split("/").includes(".."),
      "dependency patches must be retained repository files");
    const source = join(workspace, path);
    assert.equal(await realpath(source), source, "dependency patches must not redirect outside the checkout");
    const bytes = await readFile(source);
    dependencyPatchInputs[path] = digest(bytes);
    await mkdir(dirname(join(host, path)), { recursive: true });
    await writeFile(join(host, path), bytes);
  }
  // pnpm can retain a stale link: resolution when only its specifier changes.
  // Invalidate just that replaced workspace edge before deriving the file edge.
  const importers = without(record(original.importers), ["packages/sync-foundation"]);
  const importer = record(importers[fixturePath]);
  importers[fixturePath] = { ...importer, dependencies: without(record(importer.dependencies), [sdk]) };
  await writeFile(join(host, "pnpm-lock.yaml"), stringify({ ...original, importers }));
  // A frozen source install populates package content, not every registry
  // metadata record needed to replace this one edge. Native pnpm may obtain
  // missing metadata; the next comparison rejects any registry graph change.
  run(host, ["install", "--store-dir", storePath, "--prefer-offline", "--lockfile-only", "--no-frozen-lockfile", "--ignore-scripts"]);
  preserveRegistryGraph(original, await lockAt(host), archiveBytes);
  const frozenLock = await readFile(join(host, "pnpm-lock.yaml"));
  run(host, ["install", "--store-dir", storePath, "--offline", "--frozen-lockfile"]);
  assert.deepEqual(await readFile(join(host, "pnpm-lock.yaml")), frozenLock);

  const installed = await realpath(join(fixture, "node_modules", sdk));
  const pathFromHost = relative(host, installed);
  assert.ok(!isAbsolute(pathFromHost) && !pathFromHost.startsWith(".."), "SDK must resolve inside the isolated installation");
  assert.ok(!(await readdir(installed)).includes("src"), "published package must not ship implementation sources");
  const sourceFiles = await fileDigests(join(workspace, "packages/sync-foundation/dist"));
  assert.deepEqual(await fileDigests(join(installed, "dist")), sourceFiles, "installed public entries must be the exact built SDK");
  run(host, ["exec", "stack-toolchain", "doctor"]);
  run(host, ["exec", "stack-toolchain", "compile", "--project", fixturePath + "/tsconfig.json"]);
  run(fixture, ["test"]);
  if (services.length === 1) {
    run(fixture, ["test:replication"]);
    run(fixture, ["test:browser"]);
  }
  assert.deepEqual(await readFile(archivePath), archiveBytes);
  const evidence = {
    qualification: "installed-independent-hosts",
    sourceRevision: sourceRevision ?? null,
    sourceLockSha256: digest(await readFile(join(workspace, "pnpm-lock.yaml"))),
    installedLockSha256: digest(frozenLock),
    runnerSha256: digest(await readFile(import.meta.filename)),
    fixtureInputs,
    dependencyPatchInputs,
    nodeVersion: process.versions.node,
    archiveSha256: digest(archiveBytes),
    archiveBytes: archiveBytes.byteLength,
    sdkFiles: sourceFiles,
    serviceAndChromium: services.length === 1,
  };
  const output = process.env.SYNC_QUALIFICATION_OUTPUT;
  if (output !== undefined) {
    await mkdir(output, { recursive: true });
    await cp(archivePath, join(output, "sync-foundation.tgz"));
    await writeFile(join(output, "installed-hosts.json"), JSON.stringify(evidence, null, 2) + "\n");
  }
  process.stdout.write(JSON.stringify(evidence) + "\n");
}

const root = await mkdtemp(join(tmpdir(), "sync-packed-"));
try {
  const archives = join(root, "archives");
  const consumer = join(root, "consumer");
  await mkdir(archives);
  await mkdir(consumer);
  run(workspace, ["--dir", "packages/sync-foundation", "pack", "--pack-destination", archives]);
  const files = await readdir(archives);
  assert.equal(files.length, 1);
  const archive = files[0];
  assert.ok(archive !== undefined && archive.endsWith(".tgz"));
  const archivePath = join(archives, archive);
  const archiveBytes = await readFile(archivePath);
  await writeFile(join(consumer, "package.json"), JSON.stringify({
    name: "sync-packed-consumer", private: true, type: "module", packageManager: "pnpm@11.20.0",
    dependencies: { "@agent-teams/sync-foundation": "file:" + archivePath },
  }));
  run(consumer, ["install", "--store-dir", storePath, "--offline", "--ignore-scripts", "--no-frozen-lockfile"]);
  await cp(join(workspace, fixturePath, "portable-consumer.ts"), join(consumer, "portable-consumer.ts"));
  execFileSync(process.execPath, ["portable-consumer.ts"], { cwd: consumer, stdio: "inherit" });
  await installedHosts(root, archivePath, archiveBytes);
} finally {
  await rm(root, { recursive: true, force: true });
}
