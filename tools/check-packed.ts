import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { parse, stringify } from "yaml";
import { packSdkArchive } from "./pack-sdk.ts";
import { runTool } from "./process.ts";

const sdk = "@agent-teams/sync-foundation";
const contracts = "@agent-teams/sync-contracts";
interface Archive { readonly name: string; readonly root: string; readonly path: string; readonly bytes: Uint8Array }
const fixturePath = "fixtures/powersync-node";
const workspace = resolve(import.meta.dirname, "..");
const storePath = (await runTool("pnpm", ["store", "path"], { cwd: workspace })).trim();
const options = process.argv.slice(2);
assert.ok(options.length === 0 || (options.length === 1 &&
  (options[0] === "--services" || options[0] === "--direct-no-wan" || options[0] === "--identity" || options[0] === "--durable-authority")));
const services = options[0] === "--services";
const directNoWan = options[0] === "--direct-no-wan";
const identity = options[0] === "--identity";
const durableAuthority = options[0] === "--durable-authority";
const sourceRevision = process.env.SYNC_QUALIFICATION_SOURCE_SHA;
if (sourceRevision !== undefined) {
  assert.match(sourceRevision, /^[0-9a-f]{40}$/u);
  assert.equal((await runTool("git", ["rev-parse", "HEAD"], { cwd: workspace })).trim(), sourceRevision);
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

function preserveRegistryGraph(original: Record<string, unknown>, installed: Record<string, unknown>, archives: readonly Archive[]) {
  const sections = ["importers", "packages", "snapshots"];
  assert.deepEqual(without(installed, sections), without(original, sections));
  for (const section of ["packages", "snapshots"]) {
    const before = record(original[section]);
    const after = record(installed[section]);
    const additions = Object.keys(after).filter((key) => archives.some((archive) => key.startsWith(archive.name + "@file:")));
    assert.equal(additions.length, archives.length, "only the two installed artifacts are added to each locked graph");
    assert.deepEqual(without(after, additions), before, "registry versions, integrity and dependency edges must stay locked");
    if (section === "packages") {
      for (const archive of archives) {
        const matches = additions.filter((key) => key.startsWith(archive.name + "@file:"));
        assert.equal(matches.length, 1);
        const key = matches[0];
        assert.ok(key !== undefined);
        assert.equal(record(record(after[key]).resolution).integrity, "sha512-" + digest(archive.bytes, "sha512"));
      }
    }
  }
  const before = record(original.importers);
  const after = record(installed.importers);
  assert.deepEqual(Object.keys(after).toSorted(), [".", fixturePath]);
  assert.deepEqual(after["."], before["."]);
  const oldFixture = record(before[fixturePath]);
  const newFixture = record(after[fixturePath]);
  assert.deepEqual(without(newFixture, ["dependencies"]), without(oldFixture, ["dependencies"]));
  assert.deepEqual(without(record(newFixture.dependencies), [sdk, contracts]), without(record(oldFixture.dependencies), [sdk, contracts]));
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

async function run(directory: string, args: readonly string[]) {
  await runTool("pnpm", args, { cwd: directory, report: true, timeoutMs: 600_000 });
}

async function runDirectNoWan(fixture: string) {
  const socket = process.env.SYNC_PG_SOCKET_DIR;
  const output = process.env.SYNC_QUALIFICATION_OUTPUT;
  assert.ok(socket !== undefined && isAbsolute(socket), "the isolated owner requires an explicit Unix socket");
  assert.ok(output !== undefined && isAbsolute(output), "retain the isolated qualification evidence");
  assert.ok(sourceRevision !== undefined, "the isolated journey requires its exact source revision");
  await mkdir(output, { recursive: true });
  await runTool("sudo", [
    "env", "PGHOST=" + socket, "SYNC_QUALIFICATION_NO_WAN=1",
    "SYNC_QUALIFICATION_SOURCE_SHA=" + sourceRevision, "SYNC_QUALIFICATION_OUTPUT=" + output,
    "unshare", "--net", "--", "bash", "-c", 'set -e; ip link set lo up; exec "$@"', "--",
    process.execPath, "--test", "direct-no-wan.test.ts",
  ], { cwd: fixture, report: true, timeoutMs: 180_000 });
}

async function runDurableAuthority(fixture: string) {
  const root = process.env.SYNC_DURABLE_ROOT;
  const output = process.env.SYNC_QUALIFICATION_OUTPUT;
  assert.ok(root !== undefined && isAbsolute(root), "the durable fixture needs its own native PostgreSQL root");
  assert.ok(output !== undefined && isAbsolute(output));
  assert.ok(sourceRevision !== undefined);
  await mkdir(output, { recursive: true });
  await runTool("bash", ["durable-owner.sh", process.execPath], { cwd: fixture, report: true, timeoutMs: 180_000 });
  await runTool("bash", ["durable-owner.sh", process.execPath, "connected"], { cwd: fixture, report: true, timeoutMs: 180_000 });
}

async function qualifyInstalledHost(fixture: string, archiveBytes: Uint8Array) {
  if (identity) {
    const expected = process.env.SYNC_IDENTITY_SDK_SHA256;
    assert.ok(expected !== undefined && /^[0-9a-f]{64}$/u.test(expected));
    assert.equal(digest(archiveBytes), expected, "Identity consumer must use the exact qualified SDK archive");
    await run(fixture, ["test:identity"]);
  } else if (durableAuthority) { await runDurableAuthority(fixture); }
  else { await run(fixture, ["test"]); }
  if (services) {
    await run(fixture, ["test:replication"]);
    await run(fixture, ["test:browser"]);
  }
  if (directNoWan) {
    await runDirectNoWan(fixture);
  }
}

async function installedHosts(root: string, archives: readonly Archive[],
  sdkOnlyConsumerSetup: Awaited<ReturnType<typeof sdkContractsConsumer>>) {
  const implementation = archives.find((archive) => archive.name === sdk);
  const contract = archives.find((archive) => archive.name === contracts);
  assert.ok(implementation !== undefined && contract !== undefined);
  const archivePath = implementation.path;
  const archiveBytes = implementation.bytes;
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
  for (const archive of archives) {
    assert.equal(dependencies[archive.name], "workspace:*");
    dependencies[archive.name] = "file:" + archive.path;
  }
  manifest.dependencies = dependencies;
  await writeFile(join(fixture, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  const original = await lockAt(workspace);
  const configuration: unknown = parse(await readFile(join(workspace, "pnpm-workspace.yaml"), "utf8"));
  const nativeConfiguration = record(configuration);
  const patches = record(nativeConfiguration.patchedDependencies ?? {});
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
  const importers = without(record(original.importers), archives.map((archive) => archive.root));
  const importer = record(importers[fixturePath]);
  importers[fixturePath] = { ...importer, dependencies: without(record(importer.dependencies), [sdk, contracts]) };
  await writeFile(join(host, "pnpm-lock.yaml"), stringify({ ...original, importers }));
  // A frozen source install populates package content, not every registry
  // metadata record needed to replace this one edge. Native pnpm may obtain
  // missing metadata; the next comparison rejects any registry graph change.
  await run(host, ["install", "--store-dir", storePath, "--prefer-offline", "--lockfile-only", "--no-frozen-lockfile", "--ignore-scripts"]);
  preserveRegistryGraph(original, await lockAt(host), archives);
  const frozenLock = await readFile(join(host, "pnpm-lock.yaml"));
  await run(host, ["install", "--store-dir", storePath, "--offline", "--frozen-lockfile"]);
  assert.deepEqual(await readFile(join(host, "pnpm-lock.yaml")), frozenLock);

  const artifactFiles: Record<string, Record<string, string>> = {};
  for (const archive of archives) {
    const installed = await realpath(join(fixture, "node_modules", archive.name));
    const pathFromHost = relative(host, installed);
    assert.ok(!isAbsolute(pathFromHost) && !pathFromHost.startsWith(".."), "package must resolve inside the isolated installation");
    assert.ok(!(await readdir(installed)).includes("src"), "packed package must not ship implementation sources");
    const sourceFiles = await fileDigests(join(workspace, archive.root, "dist"));
    assert.deepEqual(await fileDigests(join(installed, "dist")), sourceFiles, "installed public entries must be the exact built artifact");
    artifactFiles[archive.name] = sourceFiles;
  }
  await run(host, ["exec", "stack-toolchain", "doctor"]);
  await run(host, ["exec", "stack-toolchain", "compile", "--project", fixturePath + "/tsconfig.json"]);
  await qualifyInstalledHost(fixture, archiveBytes);
  for (const archive of archives) { assert.deepEqual(await readFile(archive.path), archive.bytes); }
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
    sdkFiles: artifactFiles[sdk],
    contractsArchiveSha256: digest(contract.bytes),
    contractsArchiveBytes: contract.bytes.byteLength,
    contractsFiles: artifactFiles[contracts],
    contractOnlyConsumer: true,
    gmContractOnlyConsumer: true,
    sdkOnlyConsumerSetup,
    serviceAndChromium: services,
    directNoWan, identity, durableAuthority,
  };
  const output = process.env.SYNC_QUALIFICATION_OUTPUT;
  if (output !== undefined) {
    await mkdir(output, { recursive: true });
    await cp(archivePath, join(output, "sync-foundation.tgz"));
    await cp(contract.path, join(output, "sync-contracts.tgz"));
    await writeFile(join(output, "installed-hosts.json"), JSON.stringify(evidence, null, 2) + "\n");
  }
  process.stdout.write(JSON.stringify(evidence) + "\n");
}

async function guideExample(name: string, language: string): Promise<string> {
  const guide = await readFile(join(workspace, "docs/integration/universal-sdk.md"), "utf8");
  const marker = "<!-- sdk-example:" + name + " -->";
  const end = "<!-- /sdk-example:" + name + " -->";
  assert.equal(guide.split(marker).length, 2);
  assert.equal(guide.split(end).length, 2);
  const example = guide.slice(guide.indexOf(marker) + marker.length, guide.indexOf(end)).trim();
  const opening = "```" + language + "\n";
  assert.ok(example.startsWith(opening) && example.endsWith("\n```"));
  return example.slice(opening.length, -4) + "\n";
}

async function contractConsumer(root: string, archive: Archive) {
  const directory = join(root, "contracts-consumer");
  await mkdir(directory);
  await writeFile(join(directory, "package.json"), JSON.stringify({
    name: "contract-only-consumer", private: true, type: "module", packageManager: "pnpm@11.28.10",
    dependencies: { [contracts]: "file:" + archive.path },
  }));
  await run(directory, ["install", "--store-dir", storePath, "--offline", "--ignore-scripts", "--no-frozen-lockfile"]);
  await writeFile(join(directory, "consumer.ts"), await guideExample("contracts-consumer", "ts"));
  await writeFile(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: { target: "ES2024", module: "NodeNext", moduleResolution: "NodeNext", strict: true,
      noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, verbatimModuleSyntax: true,
      skipLibCheck: false, noEmit: true, types: [], lib: ["ES2024"] },
    files: ["consumer.ts"],
  }));
  await run(workspace, ["exec", "stack-toolchain", "compile", "--project", join(directory, "tsconfig.json")]);
  await runTool(process.execPath, ["consumer.ts"], { cwd: directory, report: true, timeoutMs: 180_000 });
  await cp(join(workspace, fixturePath, "contracts-consumer.assertions.ts"), join(directory, "contracts-consumer.assertions.ts"));
  await runTool(process.execPath, ["contracts-consumer.assertions.ts"], { cwd: directory, report: true, timeoutMs: 180_000 });
}


async function gmContractConsumer(root: string, archive: Archive) {
  const directory = join(root, "gm-contract-consumer");
  await mkdir(directory);
  await writeFile(join(directory, "package.json"), JSON.stringify({
    name: "gm-contract-only-consumer", private: true, type: "module", packageManager: "pnpm@11.28.10",
    dependencies: { [contracts]: "file:" + archive.path, "@get-modular/assembly": "0.8.0",
      "@get-modular/core": "0.8.0", "@powersync/common": "2.5.0" },
    devDependencies: { "@types/node": "26.6.11" },
  }));
  await run(directory, ["install", "--store-dir", storePath, "--prefer-offline", "--ignore-scripts", "--no-frozen-lockfile"]);
  const lock = await readFile(join(directory, "pnpm-lock.yaml"));
  await run(directory, ["install", "--store-dir", storePath, "--offline", "--ignore-scripts", "--frozen-lockfile"]);
  assert.deepEqual(await readFile(join(directory, "pnpm-lock.yaml")), lock);
  await cp(join(workspace, fixturePath, "gm-contract-consumer.assertions.ts"), join(directory, "consumer.ts"));
  await writeFile(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: { target: "ES2024", module: "NodeNext", moduleResolution: "NodeNext", strict: true,
      noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, verbatimModuleSyntax: true,
      skipLibCheck: false, noEmit: true, types: ["node"], lib: ["ES2024", "DOM", "DOM.Iterable"] },
    files: ["consumer.ts"],
  }));
  await run(workspace, ["exec", "stack-toolchain", "compile", "--project", join(directory, "tsconfig.json")]);
  await runTool(process.execPath, ["consumer.ts"], { cwd: directory, report: true, timeoutMs: 180_000 });
}

async function sdkContractsConsumer(root: string, archive: Archive) {
  const npmVersion = (await runTool("npm", ["--version"], { cwd: workspace })).trim();
  const started = performance.now();
  const directory = join(root, "sdk-contracts-consumer");
  await mkdir(directory);
  await writeFile(join(directory, "package.json"), JSON.stringify({
    name: "public-sdk-contract-consumer", version: "1.0.0", private: true, type: "module",
    dependencies: { [sdk]: "file:" + archive.path },
  }));
  const npmFlags = ["--ignore-scripts", "--omit=peer", "--no-audit", "--no-fund"];
  const installStarted = performance.now();
  await runTool("npm", ["install", ...npmFlags, "--save-exact"], { cwd: directory, report: true, timeoutMs: 180_000 });
  const initialInstallMs = performance.now() - installStarted;
  const npmLock = await readFile(join(directory, "package-lock.json"));
  const reinstallStarted = performance.now();
  await runTool("npm", ["ci", ...npmFlags, "--offline"], { cwd: directory, report: true, timeoutMs: 180_000 });
  const frozenOfflineReinstallMs = performance.now() - reinstallStarted;
  assert.deepEqual(await readFile(join(directory, "package-lock.json")), npmLock);
  const verificationStarted = performance.now();
  await writeFile(join(directory, "consumer.ts"), [
    'import type { CommandUpload, PendingUpload } from "@agent-teams/sync-foundation/contracts";',
    'import type { CommandUpload as RootUpload } from "@agent-teams/sync-foundation";',
    'type Owner = CommandUpload<string, { readonly id: string }>;',
    'type Pending = PendingUpload<string>;',
    'declare const owner: Owner;',
    'declare const pending: Pending;',
    'const compatible: RootUpload<string, { readonly id: string }> = owner;',
    'void compatible;',
    'void pending;',
    '',
  ].join("\n"));
  await writeFile(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: { target: "ES2024", module: "NodeNext", moduleResolution: "NodeNext", strict: true,
      noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, verbatimModuleSyntax: true,
      skipLibCheck: false, noEmit: true, types: [], lib: ["ES2024"] },
    files: ["consumer.ts"],
  }));
  await run(workspace, ["exec", "stack-toolchain", "compile", "--project", join(directory, "tsconfig.json")]);
  const installed = await realpath(join(directory, "node_modules", sdk));
  const manifest = record(JSON.parse(await readFile(join(installed, "package.json"), "utf8")));
  // Exact authoring pins must not narrow the admitted public compatibility contract.
  assert.deepEqual(manifest.peerDependencies, {
    "@powersync/common": "^2.5.0",
    "@get-modular/assembly": "^0.8.0",
    "@get-modular/core": "^0.8.0",
    "@get-modular/resources": "^0.2.3",
    "live-module-updates": "0.4.0",
  });
  assert.deepEqual(manifest.peerDependenciesMeta, {
    "@powersync/common": { optional: true },
    "@get-modular/assembly": { optional: true },
    "@get-modular/core": { optional: true },
    "@get-modular/resources": { optional: true },
    "live-module-updates": { optional: true },
  });
  for (const section of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    for (const developmentOnly of [contracts, "node-or-bun", "@mikro-orm/core", "@mikro-orm/postgresql"]) {
      assert.equal(record(manifest[section] ?? {})[developmentOnly], undefined,
        "the public SDK manifest must not reference development-only " + developmentOnly + ": " + section);
    }
  }
  assert.ok(!(await readdir(join(directory, "node_modules", "@agent-teams"))).includes("sync-contracts"),
    "the installed public consumer must not have the private package");
  assert.ok(!(await readdir(join(directory, "node_modules"))).includes("@mikro-orm"),
    "fixture-only optional authority peers must not enter the ordinary public consumer");
  assert.deepEqual(await fileDigests(join(installed, "dist")), await fileDigests(join(workspace, archive.root, "dist")));
  await cp(join(workspace, fixturePath, "portable-consumer.ts"), join(directory, "portable-consumer.ts"));
  await runTool(process.execPath, ["portable-consumer.ts"], { cwd: directory, report: true, timeoutMs: 180_000 });
  return {
    measurement: "automated-isolated-sdk-consumer",
    npmVersion,
    nodeVersion: process.versions.node,
    platform: process.platform,
    architecture: process.arch,
    initialInstall: "fresh directory; local SDK tarball; optional peers omitted; network permitted; cache not cleared",
    reinstall: "npm ci --offline; unchanged native lockfile",
    verification: "strict root/contracts compile with existing workspace Stack; dependency checks; actual portable SQLite execution",
    excluded: "toolchain installation, services, archive build and human onboarding",
    initialInstallMs: Math.round(initialInstallMs),
    frozenOfflineReinstallMs: Math.round(frozenOfflineReinstallMs),
    verifyAndExecuteMs: Math.round(performance.now() - verificationStarted),
    totalMs: Math.round(performance.now() - started),
  };
}

const root = await mkdtemp(join(tmpdir(), "sync-packed-"));
try {
  const output = join(root, "archives");
  const consumer = join(root, "consumer");
  await mkdir(output);
  await mkdir(consumer);
  const archives: Archive[] = [];
  for (const [name, packageRoot] of [
    [contracts, "packages/sync-contracts"],
    [sdk, "packages/sync-foundation"],
  ] as const) {
    const packageManifest = record(JSON.parse(await readFile(join(workspace, packageRoot, "package.json"), "utf8")));
    const filename = name.slice(1).replace("/", "-") + "-" + String(packageManifest.version) + ".tgz";
    if (name === sdk) {
      await packSdkArchive(output);
    } else {
      await run(workspace, ["--dir", packageRoot, "pack", "--pack-destination", output]);
    }
    const path = join(output, filename);
    archives.push({ name, root: packageRoot, path, bytes: await readFile(path) });
  }
  assert.equal((await readdir(output)).length, 2);
  const contract = archives[0];
  assert.ok(contract !== undefined);
  await contractConsumer(root, contract);
  await gmContractConsumer(root, contract);
  const implementation = archives.find((archive) => archive.name === sdk);
  assert.ok(implementation !== undefined);
  const sdkOnlyConsumerSetup = await sdkContractsConsumer(root, implementation);
  await mkdir(join(consumer, "artifacts"));
  for (const archive of archives) {
    await cp(archive.path, join(consumer, "artifacts", archive.name === contracts ? "sync-contracts.tgz" : "sync-foundation.tgz"));
  }
  const guideManifest = await guideExample("implementation-manifest", "json");
  const rootManifest = record(JSON.parse(await readFile(join(workspace, "package.json"), "utf8")));
  assert.equal(record(JSON.parse(guideManifest)).packageManager, rootManifest.packageManager,
    "The canonical installed SDK example must use the admitted package manager");
  await writeFile(join(consumer, "package.json"), guideManifest);
  await run(consumer, ["install", "--store-dir", storePath, "--offline", "--ignore-scripts", "--no-frozen-lockfile"]);
  const portableLock = await readFile(join(consumer, "pnpm-lock.yaml"));
  await run(consumer, ["install", "--store-dir", storePath, "--offline", "--frozen-lockfile"]);
  assert.deepEqual(await readFile(join(consumer, "pnpm-lock.yaml")), portableLock);
  await cp(join(workspace, fixturePath, "portable-consumer.ts"), join(consumer, "portable-consumer.ts"));
  await runTool(process.execPath, ["portable-consumer.ts"], { cwd: consumer, report: true });
  await installedHosts(root, archives, sdkOnlyConsumerSetup);
} finally {
  await rm(root, { recursive: true, force: true });
}
