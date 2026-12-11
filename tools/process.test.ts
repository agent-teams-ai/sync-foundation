import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runTool } from "./process.ts";
import { committedTree, git, isolatedEnvironment, requiredFile, sourceObservation } from "./release-observation.ts";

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
