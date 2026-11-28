import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = await mkdtemp(join(tmpdir(), "sync-packed-"));
try {
  const archives = join(root, "archives");
  const consumer = join(root, "consumer");
  await mkdir(archives);
  await mkdir(consumer);
  execFileSync("pnpm", ["--dir", "packages/sync-foundation", "pack", "--pack-destination", archives], { stdio: "inherit" });
  const files = await readdir(archives);
  assert.equal(files.length, 1);
  const archive = files[0];
  assert.ok(archive !== undefined && archive.endsWith(".tgz"));
  await writeFile(join(consumer, "package.json"), JSON.stringify({
    name: "sync-packed-consumer", private: true, type: "module", packageManager: "pnpm@11.20.0",
    dependencies: { "@agent-teams/sync-foundation": "file:" + join(archives, archive) },
  }));
  execFileSync("pnpm", ["install", "--offline", "--ignore-scripts", "--no-frozen-lockfile"], { cwd: consumer, stdio: "inherit" });
  execFileSync(process.execPath, ["--input-type=module", "--eval", `
    import assert from "node:assert/strict";
    import { settleUpload } from "@agent-teams/sync-foundation";
    let receipt = false;
    await settleUpload({ command: 1, async complete() { assert.ok(receipt); } }, {
      async submit() { return "accepted"; },
      async persistReceipt() { receipt = true; }
    });
    assert.equal(receipt, true);
    await assert.rejects(import("@powersync/common"), { code: "ERR_MODULE_NOT_FOUND" });
    await assert.rejects(import("@get-modular/assembly"), { code: "ERR_MODULE_NOT_FOUND" });
  `], { cwd: consumer, stdio: "inherit" });
} finally {
  await rm(root, { recursive: true, force: true });
}
