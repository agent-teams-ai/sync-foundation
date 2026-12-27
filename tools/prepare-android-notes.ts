import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { parse } from "yaml";

const workspace = resolve(import.meta.dirname, "..");
const profile = join(workspace, "qualification/android-connected");
const nativeFiles = [
  "App.tsx",
  "native-runtime.ts",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.c2.json",
  "codec-check.ts",
  "tsconfig.codec-check.json",
];
const requiredNotes = [
  "notes-data.ts",
  "notes-lease.ts",
  "notes-authority.transport.ts",
  "notes-client.application.ts",
  "notes-native-id.ts",
];
const sdkKey = "@agent-teams/sync-foundation@file:artifacts/sync-foundation.tgz";

function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}
function digest(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}
async function json(path: string): Promise<Record<string, unknown>> {
  const value: unknown = JSON.parse(await readFile(path, "utf8"));
  return record(value);
}
async function ordinary(path: string): Promise<Uint8Array> {
  assert.equal(
    await realpath(path),
    path,
    "Native fixture input cannot redirect outside its maintained owner",
  );
  assert.equal((await stat(path)).isFile(), true);
  return readFile(path);
}

/** Stage one native TEST Host from the existing audited Notes export and pinned upstream app. */
export async function prepareAndroidNotes(
  notes: string,
  upstreamDemo: string,
  destination: string,
) {
  assert.ok(
    [notes, upstreamDemo, destination].every(isAbsolute),
    "Use absolute input and new destination paths",
  );
  const target = join(
    await realpath(dirname(destination)),
    relative(dirname(destination), destination),
  );
  const inside = relative(workspace, target);
  assert.ok(
    isAbsolute(inside) || inside.startsWith("../"),
    "Native app must be staged outside the SDK checkout",
  );
  const exported = await json(join(notes, "example-manifest.json"));
  const inputs = record(exported.inputs);
  for (const name of requiredNotes) {
    assert.ok(Object.hasOwn(inputs, name), "Missing exported native Notes input: " + name);
  }
  if (process.env.SYNC_QUALIFICATION_SOURCE_SHA !== undefined) {
    assert.equal(exported.sourceRevision, process.env.SYNC_QUALIFICATION_SOURCE_SHA);
    assert.equal(exported.sourceDirty, false);
  }
  const archive = await ordinary(join(notes, "artifacts/sync-foundation.tgz"));
  assert.equal(digest(archive), exported.archiveSha256, "Exported SDK archive bytes drifted");
  const nativeLock: unknown = parse(await readFile(join(profile, "pnpm-lock.yaml"), "utf8"));
  const expected = record(record(record(nativeLock).packages)[sdkKey]);
  assert.equal(
    record(expected.resolution).integrity,
    "sha512-" + createHash("sha512").update(archive).digest("base64"),
    "Native locked SDK artifact changed; review the exact native cohort before updating its lock",
  );
  const upstream = await json(join(profile, "upstream-inputs.json"));
  const sourceFiles = record(upstream.files);
  for (const [name, hash] of Object.entries(sourceFiles)) {
    assert.ok(!isAbsolute(name) && !name.split("/").includes(".."));
    assert.equal(
      digest(await ordinary(join(upstreamDemo, name))),
      hash,
      "Pinned upstream native source drifted: " + name,
    );
  }
  await mkdir(target); // Refuse an existing destination, including user data.
  try {
    for (const name of Object.keys(sourceFiles)) {
      const from = join(upstreamDemo, name);
      await mkdir(dirname(join(target, name)), { recursive: true });
      await copyFile(from, join(target, name));
    }
    for (const name of nativeFiles) {
      await copyFile(join(profile, name), join(target, name));
    }
    await mkdir(join(target, "patches"));
    await copyFile(
      join(profile, "patches/cross-fetch@4.1.0.patch"),
      join(target, "patches/cross-fetch@4.1.0.patch"),
    );
    await mkdir(join(target, "artifacts"));
    await writeFile(join(target, "artifacts/sync-foundation.tgz"), archive);
    await mkdir(join(target, "notes"));
    const copied: Record<string, string> = {};
    for (const [name, value] of Object.entries(inputs)) {
      if (!/^notes[^/]*\.ts$/u.test(name) || /\.(?:test|test-support)\.ts$/u.test(name)) {
        continue;
      }
      const bytes = await ordinary(join(notes, name));
      assert.equal(digest(bytes), record(value).sha256, "Audited Notes source drifted: " + name);
      await writeFile(join(target, "notes", name), bytes);
      copied[name] = digest(bytes);
    }
    await writeFile(
      join(target, "tsconfig.json"),
      JSON.stringify({ extends: "@react-native/typescript-config" }) + "\n",
    );
    await writeFile(
      join(target, "metro.config.js"),
      "const { getDefaultConfig } = require('@react-native/metro-config');\nmodule.exports = getDefaultConfig(__dirname);\n",
    );
    const manifest = join(target, "android/app/src/main/AndroidManifest.xml");
    const original = await readFile(manifest, "utf8");
    const permission = 'android:usesCleartextTraffic="${usesCleartextTraffic}"';
    assert.equal(original.split(permission).length, 2);
    await writeFile(
      manifest,
      original.replace(
        permission,
        'android:usesCleartextTraffic="false" android:networkSecurityConfig="@xml/d19_test_network"',
      ),
    );
    await mkdir(join(target, "android/app/src/main/res/xml"), { recursive: true });
    await writeFile(
      join(target, "android/app/src/main/res/xml/d19_test_network.xml"),
      '<network-security-config><base-config cleartextTrafficPermitted="false"/><domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">127.0.0.1</domain></domain-config></network-security-config>',
    );
    assert.match(String(upstream.gradleDistributionSHA256), /^[0-9a-f]{64}$/u);
    const wrapper = join(target, "android/gradle/wrapper/gradle-wrapper.properties");
    const properties = await readFile(wrapper, "utf8");
    assert.ok(
      properties.includes("gradle-9.4.1-bin.zip") && !properties.includes("distributionSha256Sum"),
    );
    await writeFile(
      wrapper,
      properties + "\ndistributionSha256Sum=" + String(upstream.gradleDistributionSHA256) + "\n",
    );
    const evidence = {
      sourceRevision: exported.sourceRevision,
      sourceDirty: exported.sourceDirty,
      upstreamRepository: upstream.repository,
      upstreamRevision: upstream.commit,
      sdkArchiveSha256: digest(archive),
      notes: copied,
    };
    await writeFile(join(target, "native-inputs.json"), JSON.stringify(evidence, null, 2) + "\n");
    return evidence;
  } catch (error) {
    await rm(target, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1]?.endsWith("/prepare-android-notes.ts") === true) {
  const [, , notes, upstream, destination] = process.argv;
  assert.ok(
    notes !== undefined &&
      upstream !== undefined &&
      destination !== undefined &&
      process.argv.length === 5,
    "Usage: node tools/prepare-android-notes.ts /absolute/audited-notes-export /absolute/pinned-upstream-demo /absolute/new-mobile",
  );
  process.stdout.write(
    JSON.stringify(await prepareAndroidNotes(notes, upstream, destination), null, 2) + "\n",
  );
}
