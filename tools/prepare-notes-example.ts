import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { observeSourceGraph } from "@agent-teams/engineering-foundation/source-graph";
import { parse, stringify } from "yaml";
import { exactCatalogPin, packSdkArchive } from "./pack-sdk.ts";
import { runTool } from "./process.ts";

const workspace = resolve(import.meta.dirname, "..");
const fixture = "fixtures/powersync-node";
const sdk = "@agent-teams/sync-foundation";
const archivePath = "artifacts/sync-foundation.tgz";
const dependencies = ["@powersync/common", "@powersync/web", "pg", "jose", "workbox-window"];
const development = [
  "@types/node",
  "@types/pg",
  "@journeyapps/wa-sqlite",
  "vite",
  "vite-plugin-pwa",
  "@vite-pwa/assets-generator",
  "workbox-build",
  "node-or-bun",
  "stack-toolchain",
  "eslint",
];
const assets = [
  "browser.html",
  "compose.yaml",
  "service.yaml",
  "sync-config.yaml",
  "init.sql",
  "reference-app.compose.yaml",
  "service-pin.json",
  "wa-sqlite-facade.d.ts",
];

function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}

function digest(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function selectedEdges(lock: Record<string, unknown>, names: readonly string[]) {
  const importers = record(lock.importers);
  const selected: Record<string, unknown> = {};
  for (const name of names) {
    const candidates = [record(importers[fixture]), record(importers["."])];
    const edge = candidates
      .flatMap((entry) => [
        record(entry.dependencies ?? {})[name],
        record(entry.devDependencies ?? {})[name],
      ])
      .find((value) => value !== undefined);
    const pinned = record(edge);
    const specifier =
      pinned.specifier === "catalog:" ? exactCatalogPin(lock, name) : pinned.specifier;
    assert.ok(
      typeof specifier === "string" && /^\d+\.\d+\.\d+(?:[-+].+)?$/u.test(specifier),
      "Example dependencies reuse exact admitted native pins: " + name,
    );
    assert.ok(typeof pinned.version === "string" && !pinned.version.startsWith("link:"));
    selected[name] = { ...pinned, specifier };
  }
  return selected;
}

function specifiers(edges: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(edges).map(([name, edge]) => [name, record(edge).specifier]),
  );
}

async function runtimeSources(): Promise<readonly string[]> {
  const graph = await observeSourceGraph({ consumerRoot: workspace, roots: [fixture] });
  // Native qualification consumes this same SQL-backed platform adapter.
  const roots = [
    fixture + "/reference-app.cli.ts",
    fixture + "/browser.ts",
    fixture + "/notes-native-id.ts",
  ];
  const included = new Set(roots);
  for (const path of included) {
    assert.ok(graph.files.includes(path), "Reference entry or dependency must exist: " + path);
    assert.ok(
      path.startsWith(fixture + "/") && !/\.(?:test|test-support)\.ts$/u.test(path),
      "The standalone app cannot depend on a test or another workspace package: " + path,
    );
    for (const edge of graph.edges.filter((entry) => entry.from === path)) {
      included.add(edge.to);
    }
  }
  assert.deepEqual(
    graph.parseFailures.filter((entry) => included.has(entry)),
    [],
  );
  assert.deepEqual(
    graph.unresolved.filter((entry) => included.has(entry.from)),
    [],
  );
  assert.deepEqual(
    graph.unresolvedRuntimeReferences.filter((entry) => included.has(entry.from)),
    [],
  );
  const publicEntries = [sdk, sdk + "/contracts", sdk + "/powersync", sdk + "/get-modular"];
  const packages = new Set([...dependencies, ...development]);
  for (const entry of graph.external.filter((item) => included.has(item.from))) {
    const name = entry.specifier.startsWith("@")
      ? entry.specifier.split("/").slice(0, 2).join("/")
      : entry.specifier.split("/")[0];
    assert.ok(entry.specifier !== "node:test", "No test runner in the independent application");
    assert.ok(
      entry.specifier.startsWith("node:") ||
        publicEntries.includes(entry.specifier) ||
        (name !== undefined && packages.has(name)),
      "Undeclared or private consumer import: " + entry.specifier,
    );
  }
  return [...included].toSorted();
}

function verifyLockedGraph(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  archive: Uint8Array,
) {
  const optionalContextChanges: {
    snapshot: string;
    before: boolean | null;
    after: boolean | null;
  }[] = [];
  for (const key of Object.keys(before).filter(
    (name) => !["importers", "packages", "snapshots"].includes(name),
  )) {
    assert.deepEqual(
      after[key],
      before[key],
      "Selected native lock policy must remain unchanged: " + key,
    );
  }
  for (const section of ["packages", "snapshots"]) {
    const original = record(before[section]);
    const installed = record(after[section]);
    const additions = Object.keys(installed).filter((name) => name.startsWith(sdk + "@file:"));
    assert.equal(additions.length, 1, "Only the exact public SDK file edge is added");
    for (const [name, edge] of Object.entries(installed)) {
      if (additions.includes(name)) {
        continue;
      }
      if (section === "snapshots") {
        // pnpm recomputes optional reachability for the smaller consumer root.
        // Compare every actual dependency/peer edge; report this context flag
        // separately instead of mistaking it for an artifact/version change.
        const { optional: priorOptional, ...prior } = record(original[name]);
        const { optional: nextOptional, ...next } = record(edge);
        assert.ok(priorOptional === undefined || typeof priorOptional === "boolean");
        assert.ok(nextOptional === undefined || typeof nextOptional === "boolean");
        assert.deepEqual(
          next,
          prior,
          "Existing snapshot dependency/peer edges must not drift: " + name,
        );
        if (priorOptional !== nextOptional) {
          optionalContextChanges.push({
            snapshot: name,
            before: priorOptional ?? null,
            after: nextOptional ?? null,
          });
        }
      } else {
        assert.deepEqual(
          edge,
          original[name],
          "Existing registry version/integrity/metadata must not drift: " + name,
        );
      }
    }
    if (section === "packages") {
      const name = additions[0];
      assert.ok(name !== undefined);
      assert.equal(
        record(record(installed[name]).resolution).integrity,
        "sha512-" + createHash("sha512").update(archive).digest("base64"),
      );
    }
  }
  assert.deepEqual(Object.keys(record(after.importers)), ["."]);
  return optionalContextChanges;
}

async function copyExampleSources(directory: string) {
  const inputs: Record<string, { sha256: string; bytes: number; lines: number }> = {};
  for (const path of [...(await runtimeSources()), ...assets.map((name) => fixture + "/" + name)]) {
    const source = join(workspace, path);
    assert.equal(
      await realpath(source),
      source,
      "Export source must not redirect outside its maintained owner",
    );
    const bytes = await readFile(source);
    const name = basename(path);
    assert.ok(!Object.hasOwn(inputs, name), "Export paths must be unique");
    inputs[name] = {
      sha256: digest(bytes),
      bytes: bytes.byteLength,
      lines: bytes.toString("utf8").split("\n").length - 1,
    };
    await writeFile(join(directory, name), bytes);
  }
  return inputs;
}

async function writeExampleConfiguration(
  directory: string,
  nativeLock: Record<string, unknown>,
  nativeDependencies: Record<string, unknown>,
  nativeDevelopment: Record<string, unknown>,
) {
  const nativeConfiguration: unknown = parse(
    await readFile(join(workspace, "pnpm-workspace.yaml"), "utf8"),
  );
  const configuration = record(nativeConfiguration);
  delete configuration.packages;
  delete configuration.catalog;
  delete configuration.catalogs;
  delete configuration.catalogMode;
  const standaloneLock = { ...nativeLock };
  delete standaloneLock.catalogs;
  const patches = record(configuration.patchedDependencies ?? {});
  const patchInputs: Record<string, string> = {};
  for (const path of Object.values(patches)) {
    assert.ok(
      typeof path === "string" && path.startsWith("patches/") && !path.split("/").includes(".."),
    );
    assert.equal(await realpath(join(workspace, path)), join(workspace, path));
    const bytes = await readFile(join(workspace, path));
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), bytes);
    patchInputs[path] = digest(bytes);
  }
  await writeFile(join(directory, "pnpm-workspace.yaml"), stringify(configuration));
  await writeFile(
    join(directory, "pnpm-lock.yaml"),
    stringify({
      ...standaloneLock,
      importers: {
        ".": { dependencies: nativeDependencies, devDependencies: nativeDevelopment },
      },
    }),
  );
  const parsedBase: unknown = JSON.parse(
    await readFile(join(workspace, "tsconfig.base.json"), "utf8"),
  );
  const base = record(parsedBase);
  await writeFile(
    join(directory, "tsconfig.json"),
    JSON.stringify(
      {
        ...base,
        compilerOptions: {
          ...record(base.compilerOptions),
          noEmit: true,
          allowImportingTsExtensions: true,
          lib: ["ES2024", "DOM", "DOM.Iterable"],
        },
        include: ["*.ts"],
      },
      null,
      2,
    ) + "\n",
  );
  return { standaloneLock, patchInputs };
}

/** Materialize one reviewed reference application; Foundation stays in this authoring tool. */
export async function prepareNotesExample(destination: string, qualifiedArchive?: string) {
  assert.ok(isAbsolute(destination), "Provide an absolute new directory outside the SDK checkout");
  const parent = await realpath(dirname(destination));
  const directory = join(parent, basename(destination));
  const pathFromWorkspace = relative(workspace, directory);
  assert.ok(
    isAbsolute(pathFromWorkspace) || pathFromWorkspace.startsWith("../"),
    "The independent example belongs outside the SDK workspace",
  );
  // No recursive/force option: an existing directory (including its data) is never replaced.
  await mkdir(directory);
  try {
    const start = performance.now();
    const baseRevision = (await runTool("git", ["rev-parse", "HEAD"], { cwd: workspace })).trim();
    assert.match(baseRevision, /^[0-9a-f]{40}$/u);
    const sourceDirty =
      (await runTool("git", ["status", "--porcelain"], { cwd: workspace })).trim().length !== 0;
    if (process.env.SYNC_QUALIFICATION_SOURCE_SHA !== undefined) {
      assert.equal(baseRevision, process.env.SYNC_QUALIFICATION_SOURCE_SHA);
      assert.equal(
        sourceDirty,
        false,
        "Source-bound qualification requires a clean committed revision",
      );
    }
    const sourceRevision = sourceDirty ? null : baseRevision;
    const originalLockBytes = await readFile(join(workspace, "pnpm-lock.yaml"));
    const parsedLock: unknown = parse(originalLockBytes.toString("utf8"));
    const nativeLock = record(parsedLock);
    const nativeDependencies = selectedEdges(nativeLock, dependencies);
    const nativeDevelopment = selectedEdges(nativeLock, development);
    const parsedManifest: unknown = JSON.parse(
      await readFile(join(workspace, "package.json"), "utf8"),
    );
    const sourceManifest = record(parsedManifest);
    const manifest = {
      name: "sync-notes-example",
      version: "0.0.0",
      private: true,
      type: "module",
      packageManager: sourceManifest.packageManager,
      engines: sourceManifest.engines,
      scripts: {
        "setup:local": "node reference-app.cli.ts init",
        typecheck: "stack-toolchain compile --project tsconfig.json",
        build: "node reference-app.cli.ts build",
        "services:up": "node reference-app.cli.ts services:up",
        "services:down": "node reference-app.cli.ts services:down",
        start: "node reference-app.cli.ts start",
      },
      dependencies: { [sdk]: "file:" + archivePath, ...specifiers(nativeDependencies) },
      devDependencies: specifiers(nativeDevelopment),
    };
    await writeFile(join(directory, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
    await mkdir(join(directory, "artifacts"));
    const packed = qualifiedArchive ?? (await packSdkArchive(join(directory, "artifacts")));
    await cp(packed, join(directory, archivePath));
    if (qualifiedArchive === undefined) {
      await rm(packed);
    }
    const archive = await readFile(join(directory, archivePath));
    const inputs = await copyExampleSources(directory);
    const { standaloneLock, patchInputs } = await writeExampleConfiguration(
      directory,
      nativeLock,
      nativeDependencies,
      nativeDevelopment,
    );
    const guidePath = "docs/integration/offline-client-quickstart.md";
    const guide = await readFile(join(workspace, guidePath), "utf8");
    const guideUrl =
      "https://github.com/agent-teams-ai/sync-foundation/blob/" +
      (sourceRevision ?? "main") +
      "/" +
      guidePath;
    const readme = guide.replace(
      /\]\((?!https?:|#)([^)]+)\)/gu,
      (_match: string, path: string) => "](" + new URL(path, guideUrl).href + ")",
    );
    const developmentNotice = sourceDirty
      ? "> Development export from uncommitted source based on `" +
        baseRevision +
        "`. The input hashes in example-manifest.json identify these files. Remote links point to published reference documentation, not this uncommitted source.\n\n"
      : "";
    await writeFile(join(directory, "README.md"), developmentNotice + readme);
    await cp(join(workspace, fixture, "reference-app.AGENTS.md"), join(directory, "AGENTS.md"));
    await cp(join(workspace, "LICENSE"), join(directory, "LICENSE"));
    await writeFile(join(directory, ".gitignore"), "node_modules/\ndist/\n.local/\n");
    await runTool(
      "pnpm",
      [
        "install",
        "--lockfile-only",
        "--prefer-offline",
        "--no-frozen-lockfile",
        "--ignore-scripts",
      ],
      { cwd: directory, report: true, timeoutMs: 180_000 },
    );
    const frozenLock = await readFile(join(directory, "pnpm-lock.yaml"));
    const parsedFrozen: unknown = parse(frozenLock.toString("utf8"));
    const optionalContextChanges = verifyLockedGraph(standaloneLock, record(parsedFrozen), archive);
    const evidence = {
      qualification: "standalone-notes-example-inputs",
      sourceRevision,
      baseRevision,
      sourceDirty,
      profile: "single-feature-full-stream",
      archiveSha256: digest(archive),
      archiveBytes: archive.byteLength,
      sourceLockSha256: digest(originalLockBytes),
      installedLockSha256: digest(frozenLock),
      inputs,
      patchInputs,
      optionalContextChanges,
      guideSha256: digest(guide),
      nodeVersion: process.versions.node,
      preparationMs: Math.round(performance.now() - start),
    };
    await writeFile(
      join(directory, "example-manifest.json"),
      JSON.stringify(evidence, null, 2) + "\n",
    );
    return evidence;
  } catch (error) {
    // Only this invocation's newly created, not-yet-usable export is removed.
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1]?.endsWith("prepare-notes-example.ts") === true) {
  assert.equal(process.argv.length, 3, "Usage: pnpm example:prepare /absolute/new/directory");
  const destination = process.argv[2];
  assert.ok(destination !== undefined);
  const evidence = await prepareNotesExample(destination);
  process.stdout.write(
    "Prepared independent Notes app: " +
      destination +
      "\n" +
      "Read README.md; SDK SHA-256 " +
      evidence.archiveSha256 +
      "\n",
  );
}
