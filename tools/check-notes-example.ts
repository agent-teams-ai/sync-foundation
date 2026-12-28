import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { prepareNotesExample } from "./prepare-notes-example.ts";
import { runTool } from "./process.ts";

const workspace = resolve(import.meta.dirname, "..");
const root = await mkdtemp(join(tmpdir(), "sync-first-app-"));
const directory = join(root, "notes");
const output = process.env.SYNC_QUALIFICATION_OUTPUT;
const qualifiedArchive = output === undefined ? undefined : join(output, "sync-foundation.tgz");
const started = performance.now();
let journeyStarted = false;
let completed = false;

function digest(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function documentedCommands() {
  const guide = await readFile(
    join(workspace, "docs/integration/offline-client-quickstart.md"),
    "utf8",
  );
  const expected: Readonly<Record<string, readonly string[]>> = {
    source: ["pnpm install --frozen-lockfile", "pnpm example:prepare /absolute/new/path"],
    prepare: [
      "cd /absolute/new/path",
      "pnpm install --frozen-lockfile",
      "pnpm setup:local",
      "pnpm typecheck",
      "pnpm build",
      "pnpm services:up",
    ],
    start: ["pnpm start"],
    "stop-services": ["pnpm services:down"],
  };
  for (const [name, commands] of Object.entries(expected)) {
    const begin = "<!-- notes-example:" + name + " -->";
    const end = "<!-- /notes-example:" + name + " -->";
    assert.equal(guide.split(begin).length, 2);
    assert.equal(guide.split(end).length, 2);
    const block = guide.slice(guide.indexOf(begin) + begin.length, guide.indexOf(end)).trim();
    assert.equal(
      block,
      "```sh\n" + commands.join("\n") + "\n```",
      "The canonical guide and actual qualified command sequence must agree: " + name,
    );
  }
}

try {
  await documentedCommands();
  // Exercise the same public preparation script as the guide, including its
  // build/pack entrypoint. The source frozen install is the full gate's prerequisite.
  await runTool("pnpm", ["example:prepare", directory], {
    cwd: workspace,
    report: true,
    timeoutMs: 300_000,
  });
  const prepared = JSON.parse(
    await readFile(join(directory, "example-manifest.json"), "utf8"),
  ) as Awaited<ReturnType<typeof prepareNotesExample>>;
  if (qualifiedArchive !== undefined) {
    assert.equal(
      prepared.archiveSha256,
      digest(await readFile(qualifiedArchive)),
      "The first-app guide must use the same SDK bytes as the full installed qualification",
    );
  }
  for (const name of [
    "notes-data.ts",
    "notes-lease.ts",
    "notes-authority.transport.ts",
    "notes-client.application.ts",
    "notes-native-id.ts",
  ]) {
    assert.ok(
      Object.hasOwn(prepared.inputs, name),
      "The exported app retains its actual portable/native Notes source: " + name,
    );
  }
  assert.ok(!Object.keys(prepared.inputs).some((path) => /(?:test|test-support)\.ts$/u.test(path)));
  const lockBefore = await readFile(join(directory, "pnpm-lock.yaml"));
  await assert.rejects(prepareNotesExample(directory, qualifiedArchive), { code: "EEXIST" });
  assert.deepEqual(
    await readFile(join(directory, "pnpm-lock.yaml")),
    lockBefore,
    "Preparing into an existing consumer must not change its files",
  );
  let exampleArchiveSha256: string | null = null;
  if (output !== undefined) {
    assert.ok(isAbsolute(output));
    await mkdir(output, { recursive: true });
    const archive = join(output, "notes-example.tgz");
    // Package the clean, installable consumer before any local secret, browser
    // state, service data or dependency installation is created.
    assert.ok(!(await readdir(directory)).includes(".local"));
    await runTool("tar", ["--exclude=./node_modules", "-czf", archive, "-C", directory, "."], {
      cwd: workspace,
      timeoutMs: 60_000,
    });
    exampleArchiveSha256 = digest(await readFile(archive));
  }
  const installStarted = performance.now();
  await runTool("pnpm", ["install", "--frozen-lockfile"], {
    cwd: directory,
    report: true,
    timeoutMs: 600_000,
  });
  const installMs = Math.round(performance.now() - installStarted);
  assert.deepEqual(await readFile(join(directory, "pnpm-lock.yaml")), lockBefore);
  const installed = await realpath(join(directory, "node_modules/@agent-teams/sync-foundation"));
  const relativeInstalled = relative(directory, installed);
  assert.ok(
    !isAbsolute(relativeInstalled) && !relativeInstalled.startsWith(".."),
    "The app must execute its own installed SDK",
  );
  const installedFiles = await readdir(installed);
  assert.ok(!installedFiles.includes("src"));
  const organizationPackages = await readdir(join(directory, "node_modules/@agent-teams"));
  assert.ok(
    !organizationPackages.includes("sync-contracts") &&
      !organizationPackages.includes("engineering-foundation"),
  );
  const setupStarted = performance.now();
  await runTool("pnpm", ["setup:local"], { cwd: directory, report: true, timeoutMs: 30_000 });
  const setupMs = Math.round(performance.now() - setupStarted);
  const typecheckStarted = performance.now();
  await runTool("pnpm", ["typecheck"], { cwd: directory, report: true, timeoutMs: 180_000 });
  const typecheckMs = Math.round(performance.now() - typecheckStarted);
  const journeyStart = performance.now();
  journeyStarted = true;
  await runTool(process.execPath, ["--test", "standalone-browser.test.ts"], {
    cwd: join(workspace, "fixtures/powersync-node"),
    environment: { ...process.env, SYNC_EXAMPLE_DIRECTORY: directory },
    report: true,
    timeoutMs: 600_000,
  });
  assert.deepEqual(await readFile(join(directory, "pnpm-lock.yaml")), lockBefore);
  const evidence = {
    ...prepared,
    qualification: "standalone-notes-example",
    exampleArchiveSha256,
    existingDestinationRefused: true,
    privateContractInstalled: false,
    workspaceFallback: false,
    measurement: "automated-document-command-first-app",
    documentedCommandsVerified: true,
    installMs,
    setupMs,
    typecheckMs,
    journeyMs: Math.round(performance.now() - journeyStart),
    totalMs: Math.round(performance.now() - started),
    conditions:
      "fresh outside-workspace directory; exact local SDK archive; registry network permitted; native cache not cleared",
    prerequisites:
      "Node, pnpm, Docker and Chromium already installed; human onboarding time not measured",
    publicationQualified: false,
  };
  if (output !== undefined) {
    await writeFile(join(output, "notes-example.json"), JSON.stringify(evidence, null, 2) + "\n");
  }
  process.stdout.write(JSON.stringify(evidence) + "\n");
  completed = true;
} finally {
  if (completed || !journeyStarted) {
    await rm(root, { recursive: true, force: true });
  } else {
    process.stderr.write(
      "Failed example retained for scoped cleanup/diagnosis: " + directory + "\n",
    );
  }
}
