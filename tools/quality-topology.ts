import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { projectQualitySourceTopology } from "@agent-teams/feature-module-standard/quality-topology";

const profilePath = "architecture/foundation/quality-source-coverage.yaml";
const fmsPath = "architecture/foundation/feature-modules.json";
const topologyPath = "architecture/foundation/quality-source-topology.json";
const root = fileURLToPath(new URL("..", import.meta.url));

/** Native FMS production projection plus this consumer's existing test and
 * authoring-only roots. No source parser or separate quality authority.
 */
async function projection() {
  const [profileBytes, fmsBytes] = await Promise.all([
    readFile(resolve(root, profilePath)),
    readFile(resolve(root, fmsPath)),
  ]);
  const profile: unknown = parse(profileBytes.toString("utf8"));
  assert.ok(typeof profile === "object" && profile !== null && "schemaVersion" in profile &&
    profile.schemaVersion === 5 && "sourcePolicyPath" in profile &&
    typeof profile.sourcePolicyPath === "string" && "topologyPath" in profile &&
    profile.topologyPath === topologyPath);
  const native = projectQualitySourceTopology(JSON.parse(fmsBytes.toString("utf8")), profile.sourcePolicyPath);
  assert.ok(native.excludedRoots.includes("fixtures") && native.excludedRoots.includes("tools"));
  assert.deepEqual(native.toolingFiles, [], "The FMS generator currently owns no generated runtime roots");
  // Fixtures remain excluded from FMS production, but are explicitly included
  // in Foundation's existing test/census coverage. Preserve every prior root.
  return {
    ...native,
    censusRoots: [...native.censusRoots, "fixtures"].toSorted(),
    packageRoots: [...native.packageRoots, "fixtures/powersync-node"].toSorted(),
    testRoots: [...native.testRoots, "fixtures/powersync-node"].toSorted(),
    excludedRoots: native.excludedRoots.filter(path => path !== "fixtures"),
    toolingFiles: [
      "tools/check-feature-modules.ts", "tools/check-packed.ts", "tools/check-release.ts",
      "tools/release-observation.ts", "tools/embed-contract-types.ts", "tools/pack-sdk.ts",
      "tools/module-profile.ts", "tools/process.ts", "tools/process.test.ts",
      "tools/prepare-notes-example.ts", "tools/check-notes-example.ts", "tools/quality-topology.ts",
    ].toSorted(),
    derivedFrom: [
      { path: fmsPath, sha256: createHash("sha256").update(fmsBytes).digest("hex") },
      { path: profilePath, sha256: createHash("sha256").update(profileBytes).digest("hex") },
    ],
  };
}

const args = process.argv.slice(2);
assert.ok(args.length === 1 && (args[0] === "--check" || args[0] === "--write"),
  "Usage: node tools/quality-topology.ts (--check|--write)");
const expected = await projection();
const destination = resolve(root, topologyPath);
if (args[0] === "--write") {
  await writeFile(destination, JSON.stringify(expected, null, 2) + "\n");
} else {
  assert.deepEqual(JSON.parse(await readFile(destination, "utf8")), expected, "Quality topology is stale");
}
