import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runTool } from "./process.ts";

const workspace = resolve(import.meta.dirname, "..");
const sdkRoot = join(workspace, "packages/sync-foundation");
const privateContracts = "@agent-teams/sync-contracts";
const dependencySections = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;

export async function packSdkArchive(destination: string): Promise<string> {
  const output = resolve(destination);
  await mkdir(output, { recursive: true });
  const stage = await mkdtemp(join(tmpdir(), "sync-sdk-public-pack-"));
  try {
    const sourceManifest = JSON.parse(await readFile(join(sdkRoot, "package.json"), "utf8")) as Record<string, unknown>;
    const manifest = structuredClone(sourceManifest);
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
