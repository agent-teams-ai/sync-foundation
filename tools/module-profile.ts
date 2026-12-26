import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { parse } from "yaml";
import { STANDARD } from "@agent-teams/feature-module-standard";
import type { LayerRole, SurfaceMap } from "@agent-teams/feature-module-standard/node";

function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown): string {
  assert.equal(typeof value, "string");
  assert.ok(typeof value === "string");
  return value;
}
function array(value: unknown): readonly unknown[] {
  assert.ok(Array.isArray(value));
  return value;
}
function texts(value: unknown): string[] {
  return array(value).map(text);
}
function layer(role: unknown): LayerRole {
  switch (role) {
    case "domain":
    case "application":
    case "contracts":
    case "adapters":
    case "composition":
    case "testing":
      return role;
    default:
      throw new Error("Unknown FMS layer role.");
  }
}
function surfaces(value: unknown): SurfaceMap {
  const data = record(value);
  const result: SurfaceMap = {
    public: data.public === undefined ? [] : texts(data.public),
    internalApi: data.internalApi === undefined ? [] : texts(data.internalApi),
    compositionContract:
      data.compositionContract === undefined ? [] : texts(data.compositionContract),
    compositionSurface: data.compositionSurface === undefined ? [] : texts(data.compositionSurface),
    testing: data.testing === undefined ? [] : texts(data.testing),
  };
  assert.ok(Object.keys(data).every((key) => Object.hasOwn(result, key)));
  return result;
}
function module(value: unknown) {
  const data = record(value);
  const features = array(data.features).map((item) => {
    const feature = record(item);
    return {
      root: text(feature.root),
      layers: array(feature.layers).map((layerValue) => {
        const mapped = record(layerValue);
        return { root: text(mapped.root), role: layer(mapped.role) };
      }),
    };
  });
  return {
    id: text(data.id),
    sourceRoot: text(data.sourceRoot),
    testRoots: texts(data.testRoots),
    testFeaturesRoot: text(data.testFeaturesRoot),
    features,
    surfaces: surfaces(data.surfaces),
    moduleAssembly: texts(data.moduleAssembly),
  };
}


/** The admitted CMS routes are exact executable commands, not just script names.
 * Changing their meaning requires an explicit review of this local profile.
 */
export function checkCmsCommands(value: unknown, checks: readonly string[]): void {
  const scripts = record(value);
  const required = ["build", "architecture:check", "test:packed", "test:packed:services", "format:check", "check"];
  for (const command of required) {
    assert.ok(checks.includes("pnpm " + command), "missing CMS command: " + command);
  }
  const routes: Readonly<Record<string, string>> = {
    "build": "stack-toolchain compile --project packages/sync-contracts/tsconfig.build.json && stack-toolchain compile --project packages/sync-foundation/tsconfig.build.json && node tools/embed-contract-types.ts && node fixtures/powersync-node/gm-namespaces.assertions.ts",
    "architecture:check": "node tools/check-feature-modules.ts",
    "test:packed": "node tools/check-packed.ts",
    "test:packed:services": "node tools/check-packed.ts --services",
    "sdk:check": "pnpm check",
    "check:changed": "agent-teams-foundation agent-workflow changed --consumer .",
    "check:fast": "pnpm build && pnpm check:static",
    "format:check": "stack-toolchain format:check",
    "check:static": "pnpm toolchain:doctor && pnpm foundation:assert-dev-only && pnpm foundation:assert-registry && pnpm architecture:check && pnpm quality:coverage:scope && pnpm typecheck && pnpm lint:typed && pnpm format:check && pnpm quality:coverage && pnpm foundation:check",
    "check": "pnpm build && pnpm check:static && pnpm test:process && pnpm test && pnpm test:packed:services && pnpm test:example && pnpm test:release && pnpm test:release-workflow",
  };
  for (const [name, route] of Object.entries(routes)) {
    assert.equal(scripts[name], route, "unexpected CMS command body: " + name);
  }
}

/** Check the template's canonical ADR metadata and retain the scoped body decision. */
export function checkCmsDecision(decision: string): void {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n\r?\n/u.exec(decision);
  assert.ok(match?.[1] !== undefined, "missing CMS ADR frontmatter");
  const metadata = record(parse(match[1]) as unknown);
  assert.equal(metadata.id, "ADR-0004");
  assert.equal(metadata.type, "adr");
  assert.equal(metadata.status, "accepted");
  const body = decision.slice(match[0].length);
  assert.ok(body.startsWith("# ADR-0004:") && body.includes("Status: accepted direction;"),
    "missing scoped CMS acceptance");
}

async function checkCmsProfile(profile: Record<string, unknown>) {
  const cms = record(profile.consumerModuleStandard);
  const origin = record(JSON.parse(await readFile(text(cms.origin), "utf8")));
  assert.deepEqual(origin, { repository: cms.repository, commit: cms.commit, path: cms.path,
    anchor: cms.anchor, sha256: text(cms.digest).replace(/^sha256:/u, "") });
  assert.equal("sha256:" + createHash("sha256").update(await readFile(text(cms.retained))).digest("hex"), cms.digest);
  assert.equal(cms.repository, "agent-teams-ai/get-modular");
  assert.equal(cms.path, "docs/architecture/common-assembly.md");
  assert.equal(cms.anchor, "consumer-module-standard");
  assert.match(text(cms.commit), /^[0-9a-f]{40}$/u);
  assert.equal(cms.acceptingDecision, "ADR-0004");
  assert.ok(texts(profile.decisionRecords).includes(text(cms.decisionPath)));
  const decision = await readFile(text(cms.decisionPath), "utf8");
  checkCmsDecision(decision);
  assert.equal(cms.gate, "pnpm architecture:check");
  const manifest = record(JSON.parse(await readFile("package.json", "utf8")));
  checkCmsCommands(manifest.scripts, texts(cms.checks));
  const mapped = ["contracts", "staticComposition", "liveComposition", "tests"].flatMap(key => texts(cms[key]));
  assert.equal(new Set(mapped).size, mapped.length, "duplicate CMS path");
  for (const path of mapped) {
    assert.ok(!path.startsWith("/") && !path.split("/").includes(".."));
    assert.ok((await stat(path)).isFile(), "missing CMS path: " + path);
  }
  assert.ok(texts(cms.liveComposition).includes("packages/sync-foundation/src/live.ts"));
  assert.ok(texts(cms.tests).includes("fixtures/powersync-node/lmu.test.ts"));
}

export async function readModuleProfile() {
  const value: unknown = JSON.parse(
    await readFile("architecture/foundation/feature-modules.json", "utf8"),
  );
  const profile = record(value);
  const standard = record(profile.standard);
  assert.equal(standard.id, STANDARD.id);
  assert.equal(standard.version, STANDARD.version);
  assert.equal(standard.digest, STANDARD.digest);
  await checkCmsProfile(profile);
  const modules = array(profile.modules);
  assert.ok(modules.length > 0, "The owned production root requires at least one FMS module");
  return modules.map(module);
}
