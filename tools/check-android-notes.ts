import assert from "node:assert/strict";
import { basename, dirname, resolve } from "node:path";
import { observeSourceGraph } from "@agent-teams/engineering-foundation/source-graph";

const publicImports = new Set([
  "react",
  "react-native",
  "@powersync/common",
  "@powersync/react-native",
  "@agent-teams/sync-foundation/powersync",
  "text-encoding",
]);
const browserAdapters = new Set([
  "notes/notes.ts",
  "notes/notes-client.ts",
  "notes/notes-recovery.transport.ts",
]);

/** Inspect the materialized app with Foundation's parser, before native execution. */
export async function checkAndroidNotes(directory: string) {
  const root = resolve(directory);
  const prefix = basename(root) + "/";
  const graph = await observeSourceGraph({ consumerRoot: dirname(root), roots: [basename(root)] });
  const included = new Set([prefix + "App.tsx"]);
  for (const path of included) {
    const local = path.slice(prefix.length);
    assert.ok(graph.files.includes(path), "Native application source must exist: " + path);
    assert.ok(
      path.startsWith(prefix) &&
        (local === "App.tsx" || local === "native-runtime.ts" || local.startsWith("notes/")),
      "Native source escaped its fixture: " + path,
    );
    assert.ok(
      !local.startsWith("notes/browser-") && !browserAdapters.has(local),
      "Native application must not import a browser adapter: " + path,
    );
    assert.ok(
      !/\.(?:test|test-support)\.ts$/u.test(path),
      "Native application imported a test: " + path,
    );
    for (const edge of graph.edges.filter((entry) => entry.from === path)) {
      included.add(edge.to);
    }
  }
  assert.deepEqual(
    graph.parseFailures.filter((path) => included.has(path)),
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
  const external = graph.external.filter((entry) => included.has(entry.from));
  for (const entry of external) {
    assert.ok(
      publicImports.has(entry.specifier),
      "Native application imported a non-native/private surface: " + entry.specifier,
    );
    assert.ok(
      entry.specifier !== "text-encoding" || entry.from === prefix + "native-runtime.ts",
      "Native decoder belongs only to the explicit native entry",
    );
  }
  return {
    qualification: "android-connected-notes-source-closure",
    files: [...included].map((path) => path.slice(prefix.length)).toSorted(),
    edges: graph.edges.filter((entry) => included.has(entry.from)),
    external,
  };
}

if (process.argv[1]?.endsWith("/check-android-notes.ts") === true) {
  assert.equal(
    process.argv.length,
    3,
    "Usage: node tools/check-android-notes.ts /absolute/materialized/mobile",
  );
  const directory = process.argv[2];
  assert.ok(directory !== undefined);
  process.stdout.write(JSON.stringify(await checkAndroidNotes(directory), null, 2) + "\n");
}
