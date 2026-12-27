import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runTool } from "./process.ts";
import { parse } from "yaml";

const workspace = resolve(import.meta.dirname, "..");
const sdkRoot = join(workspace, "packages/sync-foundation");
const privateContracts = "@agent-teams/sync-contracts";
const dependencySections = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;

function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}

/** Read a resolved default-catalog entry from the native lock, not a registry resolver. */
export function exactCatalogPin(lock: Record<string, unknown>, name: string): string {
  const entry = record(record(record(lock.catalogs).default)[name]);
  const pin = entry.specifier;
  assert.ok(typeof pin === "string" && /^\d+\.\d+\.\d+$/u.test(pin), "Non-exact native catalog entry: " + name);
  assert.equal(entry.version, pin, "Native catalog resolution changed: " + name);
  return pin;
}

// Workspace installation is exact; distribution retains its existing public
// optional peer contracts. Changing a lower bound is a separate API decision.
const publicPeerRanges = {
  "@powersync/common": "^2.5.0",
  "@get-modular/assembly": "^0.8.0",
  "@get-modular/core": "^0.8.0",
  "@get-modular/resources": "^0.2.3",
  "live-module-updates": "0.4.0",
};

export async function packSdkArchive(destination: string): Promise<string> {
  const output = resolve(destination);
  await mkdir(output, { recursive: true });
  const stage = await mkdtemp(join(tmpdir(), "sync-sdk-public-pack-"));
  try {
    const sourceManifest = JSON.parse(await readFile(join(sdkRoot, "package.json"), "utf8")) as Record<string, unknown>;
    const manifest = structuredClone(sourceManifest);
    const lock = record(parse(await readFile(join(workspace, "pnpm-lock.yaml"), "utf8")));
    for (const section of dependencySections) {
      if (manifest[section] === undefined) { continue; }
      const deps = record(manifest[section]);
      for (const [name, specifier] of Object.entries(deps)) {
        if (specifier === "catalog:") { deps[name] = exactCatalogPin(lock, name); }
        else { assert.ok(typeof specifier === "string" && !specifier.startsWith("catalog:"), "Unsupported catalog reference"); }
      }
      manifest[section] = deps;
    }
    const peers = record(manifest.peerDependencies);
    assert.deepEqual(Object.keys(peers).toSorted(), Object.keys(publicPeerRanges).toSorted());
    for (const [name, range] of Object.entries(publicPeerRanges)) {
      assert.equal(peers[name], range.replace(/^\^/u, ""), "Review the public peer contract before changing its admitted pin: " + name);
      peers[name] = range;
    }
    manifest.peerDependencies = peers;
    for (const section of dependencySections) {
      const dependencies = manifest[section];
      if (typeof dependencies === "object" && dependencies !== null && !Array.isArray(dependencies)) {
        delete (dependencies as Record<string, unknown>)[privateContracts];
        if (Object.keys(dependencies).length === 0) { delete manifest[section]; }
      }
    }
    for (const section of dependencySections) {
      const dependencies = manifest[section];
      assert.equal(
        typeof dependencies === "object" && dependencies !== null && !Array.isArray(dependencies)
          ? (dependencies as Record<string, unknown>)[privateContracts]
          : undefined,
        undefined,
        "the public SDK archive cannot declare the private contracts workspace package",
      );
    }
    await writeFile(join(stage, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
    for (const name of ["dist", "README.md", "CHANGELOG.md", "LICENSE", "NOTICE"]) {
      await cp(join(sdkRoot, name), join(stage, name), { recursive: true });
    }
    await runTool("pnpm", ["pack", "--pack-destination", output], { cwd: stage, report: true, timeoutMs: 120_000 });
    const packageName = String(manifest.name);
    const packageVersion = String(manifest.version);
    assert.equal(packageName, "@agent-teams/sync-foundation");
    assert.match(packageVersion, /^0\.\d+\.\d+$/u);
    const filename = packageName.slice(1).replace("/", "-") + "-" + packageVersion + ".tgz";
    const archive = join(output, filename);
    await readFile(archive);
    return archive;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

if (process.argv[1]?.endsWith("pack-sdk.ts") === true) {
  const destination = process.argv[2] ?? ".qualification/packages";
  process.stdout.write((await packSdkArchive(destination)) + "\n");
}
