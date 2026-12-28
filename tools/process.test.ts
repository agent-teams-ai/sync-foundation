import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runTool } from "./process.ts";
import { checkCmsCommands, checkCmsDecision } from "./module-profile.ts";
import { committedTree, git, inventory, isolatedEnvironment, requiredFile, sourceObservation } from "./release-observation.ts";

await test("qualification commands await real completion, preserve exact env and reject nonzero exits", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "sync-process-policy-"));
  try {
    const output = await runTool(process.execPath, ["--input-type=module", "--eval",
      'await new Promise(resolve => setTimeout(resolve, 20)); process.stdout.write(JSON.stringify(process.env));',
    ], { cwd, environment: { SYNC_PROCESS_TEST: "exact-✓", SYNC_UNDEFINED_TEST: undefined } });
    const observed: unknown = JSON.parse(output);
    assert.deepEqual(observed, { SYNC_PROCESS_TEST: "exact-✓" });
    await assert.rejects(runTool(process.execPath, ["--eval", "process.exitCode = 23"], { cwd }),
      /failed: exit=23, signal=null/u);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

await test("committed observation retains raw blobs and modes without changing the live candidate index", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-process-git-"));
  try {
    const candidate = join(root, "candidate");
    const control = join(root, "control");
    await mkdir(candidate);
    await mkdir(control);
    const environment = await isolatedEnvironment(control);
    const binary = Buffer.from([0x00, 0xff, 0x80, 0x0a, 0xc3, 0x28]);
    const target = Buffer.from([0x74, 0x61, 0x72, 0x67, 0x65, 0x74, 0xff]);
    await writeFile(join(candidate, "archive.bin"), binary);
    await writeFile(join(candidate, "executable"), "a retained executable\n", { mode: 0o755 });
    await chmod(join(candidate, "executable"), 0o755);
    await symlink(target, join(candidate, "link"));
    await git(candidate, environment, ["init", "--quiet", "--initial-branch=main"]);
    await git(candidate, environment, ["add", "--all"]);
    await git(candidate, environment, ["commit", "--quiet", "--message", "TEST: exact committed bytes"]);
    await writeFile(join(candidate, "archive.bin"), "changed after baseline commit\n");
    const before = await sourceObservation(candidate, environment);
    const indexBefore = await readFile(join(candidate, ".git/index"));
    const captured = await committedTree(candidate, environment);
    assert.deepEqual(requiredFile(captured, "archive.bin").bytes, binary);
    assert.deepEqual(requiredFile(captured, "link").bytes, target);
    assert.equal(requiredFile(captured, "link").leaf.mode, "120000");
    assert.equal(requiredFile(captured, "executable").leaf.mode, "100755");
    assert.deepEqual(await readFile(join(candidate, ".git/index")), indexBefore);
    assert.deepEqual(await sourceObservation(candidate, environment), before);

    // Even an explicit Git checkout conversion cannot silently weaken the
    // baseline: exported bytes must still match the observed committed OID.
    await writeFile(join(candidate, "converted.txt"), "first\nsecond\n");
    await writeFile(join(candidate, ".gitattributes"), "converted.txt text eol=crlf\n");
    await git(candidate, environment, ["add", "--all"]);
    await git(candidate, environment, ["commit", "--quiet", "--message", "TEST: checkout conversion rejection"]);
    await assert.rejects(committedTree(candidate, environment), /exported bytes must match the actual committed Git blob/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

await test("CMS qualification rejects no-op or altered required command bodies", async () => {
  const manifest: unknown = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const profile: unknown = JSON.parse(await readFile(new URL("../architecture/foundation/feature-modules.json", import.meta.url), "utf8"));
  assert.ok(typeof manifest === "object" && manifest !== null && "scripts" in manifest);
  assert.ok(typeof manifest.scripts === "object" && manifest.scripts !== null);
  const scripts = manifest.scripts;
  assert.ok(typeof profile === "object" && profile !== null && "consumerModuleStandard" in profile);
  const cms = profile.consumerModuleStandard;
  assert.ok(typeof cms === "object" && cms !== null && "checks" in cms && Array.isArray(cms.checks));
  const checks = cms.checks.map((value: unknown) => {
    assert.ok(typeof value === "string");
    return value;
  });
  checkCmsCommands(scripts, checks);
  for (const command of ["build", "architecture:check", "test:packed", "test:packed:services", "sdk:check", "check:changed", "check:fast", "check:static", "format:check", "check"]) {
    assert.throws(() => {
      checkCmsCommands({ ...scripts, [command]: 'node -e "process.exit(0)"' }, checks);
    }, /unexpected CMS command body/u, command);
  }
  assert.throws(() => {
    checkCmsCommands({ ...scripts, "test:packed:services": "node tools/check-packed.ts" }, checks);
  }, /unexpected CMS command body/u);
  assert.throws(() => {
    checkCmsCommands(scripts, checks.filter(command => command !== "pnpm test:packed:services"));
  }, /missing CMS command/u);
  assert.throws(() => {
    checkCmsCommands(scripts, checks.filter(command => command !== "pnpm format:check"));
  }, /missing CMS command/u);
});

await test("CMS qualification requires canonical accepted ADR metadata and scoped acceptance", async () => {
  const decision = await readFile(new URL("../docs/decisions/0004-independent-sync-contracts-and-live-composition.md", import.meta.url), "utf8");
  checkCmsDecision(decision);
  for (const [original, replacement] of [
    ["id: ADR-0004", "id: ADR-0005"],
    ["type: adr", "type: plan"],
    ["status: accepted", "status: proposed"],
    ["# ADR-0004:", "# ADR-0005:"],
    ["Status: accepted direction;", "Status: proposed direction;"],
  ] as const) {
    assert.ok(decision.includes(original));
    assert.throws(() => { checkCmsDecision(decision.replace(original, replacement)); });
  }
  assert.throws(() => { checkCmsDecision(decision.slice(decision.indexOf("# ADR-0004:"))); },
    /missing CMS ADR frontmatter/u);
});

await test("native service fixtures retain each reviewed platform graph and matching override", async () => {
  // Platform setup inputs must never enter the deliberately flat packed Host.
  const host = new URL("../fixtures/powersync-node/", import.meta.url);
  const unexpected = (await readdir(host, { withFileTypes: true }))
    .filter(entry => !["node_modules", "dist", ".cache"].includes(entry.name) && !entry.isFile())
    .map(entry => entry.name);
  assert.deepEqual(unexpected, [], "native service fixtures must stay outside the copied Host inventory");
  // Independent immutable CI artifact hashes, not values read from the workflow.
  for (const [platform, digest, mysql2] of [
    ["windows", "c0fcfcd6dc779f11f1c7c35b33b0b15d3dc515145ffa9a7710d8f5ac5cc14c0b", "3.26.6"],
    ["macos", "f52dbd921a31ac8b0ff702271c03343da4bc03905980178776cc28de5b423310", "3.26.7"],
  ] as const) {
    const fixture = new URL("./qualification/native-service-locks/", import.meta.url);
    const lock = await readFile(new URL(platform + ".package-lock.json", fixture));
    assert.equal(createHash("sha256").update(lock).digest("hex"), digest, platform);
    const manifest: unknown = JSON.parse(await readFile(new URL(platform + ".package.json", fixture), "utf8"));
    assert.ok(typeof manifest === "object" && manifest !== null && "name" in manifest &&
      "version" in manifest && "dependencies" in manifest && "overrides" in manifest);
    assert.equal(manifest.name, "native-powersync");
    assert.equal(manifest.version, "1.0.0");
    assert.deepEqual(manifest.dependencies, { "@powersync/service-image": "1.29.1" });
    assert.deepEqual(manifest.overrides, { mysql2 });
  }
});

await test("release inventory admits only the named Android manifest as a private non-versioned package", async () => {
  const root = await mkdtemp(join(tmpdir(), "sync-release-inventory-"));
  try {
    const environment = await isolatedEnvironment(root);
    const workspace = join(import.meta.dirname, "..");
    const tree = (await sourceObservation(workspace, environment)).tree;
    const path = "qualification/android-connected/package.json";
    const android = inventory(tree).find((entry) => entry.manifestPath === path);
    assert.ok(android);
    assert.equal(android.classification, "private");
    assert.equal(android.versioning, "unversioned");
    const unexpected = new Map(tree).set("qualification/unknown/package.json", requiredFile(tree, path));
    assert.throws(() => inventory(unexpected), /all actual source package manifests must be classified/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
