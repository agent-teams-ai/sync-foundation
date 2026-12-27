import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareAndroidNotes } from "./prepare-android-notes.ts";

await test("native preparation rejects relative paths, missing exports, archive substitution and redirected inputs", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "native-input-rejection-")));
  const notes = join(root, "notes");
  const target = join(root, "new-mobile");
  try {
    await assert.rejects(prepareAndroidNotes("relative", root, target), /absolute/u);
    await mkdir(notes);
    const required = [
      "notes-data.ts",
      "notes-lease.ts",
      "notes-authority.transport.ts",
      "notes-client.application.ts",
      "notes-native-id.ts",
    ];
    const manifest = {
      sourceRevision: process.env.SYNC_QUALIFICATION_SOURCE_SHA ?? null,
      sourceDirty: false,
      archiveSha256: "invalid",
      inputs: {},
    };
    await writeFile(join(notes, "example-manifest.json"), JSON.stringify(manifest));
    await assert.rejects(
      prepareAndroidNotes(notes, root, target),
      /Missing exported native Notes input/u,
    );
    await mkdir(join(notes, "artifacts"));
    const bytes = new TextEncoder().encode("unqualified SDK bytes");
    await writeFile(join(notes, "artifacts/sync-foundation.tgz"), bytes);
    const inputs = Object.fromEntries(required.map((name) => [name, { sha256: "invalid" }]));
    await writeFile(join(notes, "example-manifest.json"), JSON.stringify({ ...manifest, inputs }));
    await assert.rejects(
      prepareAndroidNotes(notes, root, target),
      /Exported SDK archive bytes drifted/u,
    );
    await writeFile(
      join(notes, "example-manifest.json"),
      JSON.stringify({
        ...manifest,
        inputs,
        archiveSha256: createHash("sha256").update(bytes).digest("hex"),
      }),
    );
    await assert.rejects(
      prepareAndroidNotes(notes, root, target),
      /Native locked SDK artifact changed/u,
    );
    await rm(join(notes, "artifacts/sync-foundation.tgz"));
    await writeFile(join(root, "outside.tgz"), bytes);
    await symlink(join(root, "outside.tgz"), join(notes, "artifacts/sync-foundation.tgz"));
    await assert.rejects(prepareAndroidNotes(notes, root, target), /cannot redirect/u);
    await assert.rejects(readFile(join(target, "package.json")), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
