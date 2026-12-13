import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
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
  assert.ok(decision.startsWith("# ADR-0004:") && decision.includes("Status: accepted direction;"));
  assert.equal(cms.gate, "pnpm architecture:check");
  const manifest = record(JSON.parse(await readFile("package.json", "utf8")));
  const scripts = record(manifest.scripts);
  const checks = texts(cms.checks);
  for (const command of ["architecture:check", "test:packed", "test:packed:services", "check"]) {
    assert.ok(checks.includes("pnpm " + command));
    assert.equal(typeof scripts[command], "string");
  }
  assert.ok(text(scripts["check:static"]).includes("pnpm architecture:check"));
  assert.ok(text(scripts.check).includes("pnpm test:packed:services"));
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
