import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { checkReleaseCandidate } from "@agent-teams/release-checks";
import type { ExpectedInputs, InputBinding, PermittedChange, PlannedRelease } from "@agent-teams/release-checks";
import {
  candidateTree, committedTree, configPath, copyInputs, digest, fixtureName, fixtureRoot, git,
  intention, intentId, intentPath, intentSummary, inventory, isolatedEnvironment, manifest,
  object, observedCandidate, officialReleases, parseObject, requiredFile, sdkName, sdkRoot,
  sourceObservation, treeDigest, treeIdentity,
} from "./release-observation.ts";
import type { CapturedTree, SourceObservation } from "./release-observation.ts";
import { runTool } from "./process.ts";

const workspace = resolve(import.meta.dirname, "..");
assert.equal(process.argv.length, 2, "this qualification has no publication or plan-writing CLI mode");
const cliManifest = fileURLToPath(import.meta.resolve("@changesets/cli/package.json"));
const cliEntry = fileURLToPath(import.meta.resolve("@changesets/cli/bin.js"));
const publicChecksManifest = fileURLToPath(import.meta.resolve("@agent-teams/release-checks/package.json"));
const config = {
  changelog: "@changesets/cli/changelog", commit: false, fixed: [], linked: [],
  access: "restricted", baseBranch: "main", updateInternalDependencies: "patch",
  ignore: [], privatePackages: { version: true, tag: false }, format: false,
};
const intentText = '---\n"' + sdkName + '": minor\n---\n\n' + intentSummary + "\n";

async function engineIdentity() {
  const metadata = parseObject(await readFile(cliManifest));
  assert.equal(metadata.name, "@changesets/cli");
  assert.equal(metadata.version, "3.1.0");
  assert.equal(object(metadata.bin ?? null).changeset, "bin.js");
  assert.equal(object(metadata.exports ?? null)["./bin.js"], "./bin.js");
  assert.equal(resolve(dirname(cliManifest), "bin.js"), cliEntry);
  const checks = parseObject(await readFile(publicChecksManifest));
  assert.equal(checks.name, "@agent-teams/release-checks");
  assert.equal(checks.version, "0.1.0");
  return { name: "@changesets/cli", version: "3.1.0", digest: digest(await readFile(cliEntry)) };
}

async function runEngine(candidate: string, environment: NodeJS.ProcessEnv, args: readonly string[]): Promise<string> {
  return runTool(process.execPath, [cliEntry, ...args], { cwd: candidate, environment, timeoutMs: 60_000 });
}

function assertSourceIdentity(before: SourceObservation, after: SourceObservation): void {
  assert.equal(after.head, before.head);
  assert.equal(after.status, before.status, "qualification must not change the source Git state");
  assert.deepEqual(treeIdentity(after.tree), treeIdentity(before.tree), "source bytes, presence and modes must remain unchanged");
}

function expectedReleases(currentVersion: string, nextVersion: string): readonly PlannedRelease[] {
  return [
    { packageName: sdkName, manifestPath: sdkRoot + "/package.json", type: "minor",
      oldVersion: currentVersion, newVersion: nextVersion, intentIds: [intentId] },
    { packageName: fixtureName, manifestPath: fixtureRoot + "/package.json", type: "patch",
      oldVersion: "0.0.0", newVersion: "0.0.1", intentIds: [] },
  ];
}

function permittedChanges(before: CapturedTree): readonly PermittedChange[] {
  const ordinary = { type: "file", mode: "100644" } as const;
  const changes: PermittedChange[] = [];
  for (const root of [sdkRoot, fixtureRoot]) {
    changes.push({ path: root + "/package.json", classification: "package-manifest", kind: "modified",
      before: ordinary, after: ordinary, contentAuthority: "release-checks-version-only-manifest-relation" });
    const exists = before.has(root + "/CHANGELOG.md");
    changes.push({ path: root + "/CHANGELOG.md", classification: "package-changelog", kind: exists ? "modified" : "added",
      before: exists ? ordinary : null, after: ordinary, contentAuthority: "sync-release-exact-changelog-lines" });
  }
  changes.push({ path: intentPath, classification: "consumed-intention", kind: "deleted",
    before: ordinary, after: null, contentAuthority: "original-intention-removal" });
  return changes;
}

function changelogLines(captured: CapturedTree, path: string): string[] {
  return Buffer.from(requiredFile(captured, path).bytes).toString("utf8")
    .split("\n").map((line) => line.trimEnd()).filter((line) => line.trim().length > 0);
}

function validateChangelogs(before: CapturedTree, tree: CapturedTree, temporaryCommit: string, nextVersion: string): void {
  const previous = (root: string, name: string) => {
    const path = root + "/CHANGELOG.md";
    if (!before.has(path)) { return []; }
    const prior = changelogLines(before, path);
    assert.equal(prior[0], "# " + name);
    return prior.slice(1);
  };
  const commit = temporaryCommit.slice(0, 7);
  assert.deepEqual(changelogLines(tree, sdkRoot + "/CHANGELOG.md"), [
    "# " + sdkName, "## " + nextVersion, "### Minor Changes", "- " + commit + ": " + intentSummary,
    ...previous(sdkRoot, sdkName),
  ], "every nonempty SDK changelog line is owned and independently checked");
  assert.deepEqual(changelogLines(tree, fixtureRoot + "/CHANGELOG.md"), [
    "# " + fixtureName, "## 0.0.1", "### Patch Changes",
    "- Updated dependencies [" + commit + "]", "  - " + sdkName + "@" + nextVersion,
    ...previous(fixtureRoot, fixtureName),
  ], "every nonempty dependent changelog line is owned and independently checked");
}

async function qualify(root: string) {
  const candidate = join(root, "candidate");
  const control = join(root, "control");
  await mkdir(candidate);
  await mkdir(control);
  const environment = await isolatedEnvironment(control);
  const source = await sourceObservation(workspace, environment);
  const declaredRevision = process.env.SYNC_QUALIFICATION_SOURCE_SHA;
  if (process.env.CI !== undefined && process.env.CI !== "" && process.env.CI !== "false") {
    assert.ok(declaredRevision !== undefined, "CI qualification requires its declared source SHA");
    assert.equal(source.status, "", "CI qualification requires a clean exact source checkout");
  }
  if (declaredRevision !== undefined) {
    assert.match(declaredRevision, /^[0-9a-f]{40}$/u);
    assert.equal(source.head, declaredRevision);
  }
  const actualPackages = inventory(source.tree);
  const currentVersion = actualPackages.find((pkg) => pkg.name === sdkName)?.before.semantic.version;
  assert.ok(typeof currentVersion === "string");
  const versionMatch = /^0\.(0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u.exec(currentVersion);
  assert.ok(versionMatch !== null && Number.isSafeInteger(Number(versionMatch[1]) + 1));
  const nextVersion = "0." + (Number(versionMatch[1]) + 1) + ".0";
  await engineIdentity();
  await copyInputs(source.tree, candidate);
  await mkdir(join(candidate, ".changeset"));
  await writeFile(join(candidate, configPath), JSON.stringify(config, null, 2) + "\n", { mode: 0o644 });
  await writeFile(join(candidate, intentPath), intentText, { mode: 0o644 });
  await git(candidate, environment, ["init", "--quiet", "--initial-branch=main"]);
  await git(candidate, environment, ["add", "--all"]);
  await git(candidate, environment, ["commit", "--quiet", "--message", "TEST: private release qualification inputs"]);
  assert.equal((await git(candidate, environment, ["remote"])).trim(), "", "disposable Git has no remote");
  const temporaryCommit = (await git(candidate, environment, ["rev-parse", "HEAD"])).trim();
  const before = await committedTree(candidate, environment);
  assert.deepEqual(treeIdentity(await candidateTree(candidate)), treeIdentity(before));
  const packages = inventory(before);
  assert.deepEqual(packages, actualPackages, "the actual four source manifests are copied without semantic or byte edits");
  const planPath = join(control, "official-status.json");
  const statusOutput = await runEngine(candidate, environment, ["status", "--output", planPath]);
  assert.deepEqual(treeIdentity(await candidateTree(candidate)), treeIdentity(before), "official status must leave every candidate leaf unchanged");
  const planBytes = await readFile(planPath);
  const releases = officialReleases(planBytes, packages);
  for (const expected of expectedReleases(currentVersion, nextVersion)) {
    assert.deepEqual(releases.find((release) => release.packageName === expected.packageName), expected);
  }
  const permissions = permittedChanges(before);
  const policyPath = join(control, "accepted-policy.json");
  const policy = {
    profile: "sync-release-qualification", config,
    classifications: packages.map(({ name, root: packageRoot, classification, versioning }) => ({ name, root: packageRoot, classification, versioning })),
    releases: expectedReleases(currentVersion, nextVersion), permittedChanges: permissions,
    changelogAuthority: "every nonempty line checked against temporary commit, intent and versions",
  };
  await writeFile(policyPath, JSON.stringify(policy, null, 2) + "\n", { mode: 0o444 });

  // Each call re-observes the source, installed engine, baseline inventory,
  // config/native lock, original intention, policy and frozen official plan.
  async function binding(): Promise<InputBinding> {
    const currentSource = await sourceObservation(workspace, environment);
    assertSourceIdentity(source, currentSource);
    assert.equal((await git(candidate, environment, ["rev-parse", "HEAD"])).trim(), temporaryCommit);
    const original = await committedTree(candidate, environment);
    const current = await candidateTree(candidate);
    return {
      source: { repository: "https://github.com/agent-teams-ai/sync-foundation",
        identity: currentSource.head, digest: treeDigest(currentSource.tree) },
      engine: await engineIdentity(),
      configDigest: digest(JSON.stringify([configPath, "pnpm-workspace.yaml", "pnpm-lock.yaml"]
        .map((path) => [path, requiredFile(current, path).leaf]))),
      inventoryDigest: digest(JSON.stringify(inventory(original))),
      policyDigest: digest(await readFile(policyPath)),
      intentsDigest: digest(JSON.stringify([intention(original)])),
      planDigest: digest(await readFile(planPath)),
    };
  }

  const expected: ExpectedInputs = {
    binding: await binding(), packages, intents: [intention(before)],
    plan: { releases, consumptions: [{ intentId, effect: { kind: "remove" } }] },
    permittedChanges: permissions,
  };
  const frozenExpected = JSON.stringify(expected, null, 2) + "\n";
  const expectedPath = join(control, "frozen-expected.json");
  await writeFile(expectedPath, frozenExpected, { mode: 0o444 });
  assert.deepEqual(await readFile(planPath), planBytes);
  assert.deepEqual(treeIdentity(await candidateTree(candidate)), treeIdentity(before));
  // Changesets recomputes from these unchanged inputs through its real CLI.
  const versionOutput = await runEngine(candidate, environment, ["version"]);
  const after = await candidateTree(candidate);
  const observed = observedCandidate(await committedTree(candidate, environment), after, await binding(), permissions);
  validateChangelogs(before, after, temporaryCommit, nextVersion);
  assert.equal(JSON.stringify(expected, null, 2) + "\n", frozenExpected);
  assert.equal(await readFile(expectedPath, "utf8"), frozenExpected);
  const positive = checkReleaseCandidate({ schemaVersion: 1, expected, observed });
  assert.equal(positive.outcome, "passed", JSON.stringify(positive));

  // A fresh additional export must reject against the SAME frozen inputs.
  const sdkPath = sdkRoot + "/package.json";
  const goodManifest = manifest(after, sdkPath).semantic;
  const altered = { ...goodManifest, exports: {
    ...object(goodManifest.exports ?? null), "./private-qualification-tamper": "./dist/index.js",
  } };
  await writeFile(join(candidate, sdkPath), JSON.stringify(altered, null, 2) + "\n");
  const tamperedTree = await candidateTree(candidate);
  const tampered = observedCandidate(await committedTree(candidate, environment), tamperedTree, await binding(), permissions);
  const negative = checkReleaseCandidate({ schemaVersion: 1, expected, observed: tampered });
  assert.equal(negative.outcome, "rejected");
  assert.ok(negative.diagnostics.some((diagnostic) => diagnostic.code === "manifest.content-changed" && diagnostic.path === sdkPath));
  assert.equal(JSON.stringify(expected, null, 2) + "\n", frozenExpected);
  assert.equal(await readFile(expectedPath, "utf8"), frozenExpected);
  assert.deepEqual(await readFile(planPath), planBytes);
  assertSourceIdentity(source, await sourceObservation(workspace, environment));
  assert.equal((await git(candidate, environment, ["remote"])).trim(), "");
  return {
    schemaVersion: 1, qualification: "release-engine-and-candidate-relation",
    source: { revision: source.head, state: source.status === "" ? "clean" : "local-working-tree",
      declaredRevision: declaredRevision ?? null, dirtyStatus: source.status, digest: treeDigest(source.tree) },
    nodeVersion: process.versions.node, temporaryCommit,
    engineEntry: { path: cliEntry, digest: digest(await readFile(cliEntry)) },
    nativeLockDigest: requiredFile(source.tree, "pnpm-lock.yaml").leaf.digest,
    officialPlan: parseObject(planBytes), officialPlanDigest: digest(planBytes),
    frozenExpectedDigest: digest(frozenExpected), expected, observed, positive,
    negative: { observed: tampered, report: negative },
    engineOutput: { status: statusOutput, version: versionOutput },
    sourceUnchanged: true, registryWrite: false, publicationQualified: false,
  };
}

const root = await mkdtemp(join(tmpdir(), "sync-private-release-"));
try {
  const evidence = await qualify(root);
  const output = process.env.SYNC_QUALIFICATION_OUTPUT;
  if (output !== undefined) {
    const destination = resolve(output);
    const fromSource = relative(workspace, destination);
    assert.ok(fromSource === ".qualification" || fromSource === ".." || fromSource.startsWith(".." + sep) || isAbsolute(fromSource),
      "retain evidence in the existing ignored qualification directory or outside the source checkout");
    await mkdir(destination, { recursive: true });
    assert.equal(await realpath(destination), destination, "evidence directory must not redirect into source files");
    const staged = join(destination, ".release-qualification-" + randomUUID() + ".json");
    try {
      await writeFile(staged, JSON.stringify(evidence, null, 2) + "\n", { flag: "wx" });
      await rename(staged, join(destination, "release-qualification.json"));
    } finally { await rm(staged, { force: true }); }
  }
  process.stdout.write(JSON.stringify({
    qualification: evidence.qualification,
    source: { revision: evidence.source.revision, state: evidence.source.state, digest: evidence.source.digest },
    positive: evidence.positive.outcome, negative: evidence.negative.report.outcome,
    packages: evidence.positive.packageChanges, sourceUnchanged: evidence.sourceUnchanged,
  }) + "\n");
} finally { await rm(root, { recursive: true, force: true }); }
