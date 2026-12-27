import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkAndroidNotes } from "./check-android-notes.ts";

await test("native closure accepts portable Notes and rejects browser, private and unresolved edges", async () => {
  const directory = await mkdtemp(join(tmpdir(), "native-notes-graph-"));
  try {
    await mkdir(join(directory, "notes"));
    await writeFile(join(directory, "notes/notes-data.ts"), "export const value = 1;\n");
    await writeFile(
      join(directory, "App.tsx"),
      'import { value } from "./notes/notes-data.ts"; export default value;\n',
    );
    assert.deepEqual((await checkAndroidNotes(directory)).files, [
      "App.tsx",
      "notes/notes-data.ts",
    ]);
    await writeFile(join(directory, "notes/browser-credentials.ts"), "export const lease = 1;\n");
    await writeFile(join(directory, "App.tsx"), 'import "./notes/browser-credentials.ts";\n');
    await assert.rejects(checkAndroidNotes(directory), /must not import a browser adapter/u);
    await writeFile(join(directory, "App.tsx"), 'import "@powersync/common/lib/private.js";\n');
    await assert.rejects(checkAndroidNotes(directory), /non-native\/private surface/u);
    await writeFile(
      join(directory, "native-runtime.ts"),
      'import TextEncoding from "text-encoding"; export default TextEncoding;\n',
    );
    await writeFile(join(directory, "App.tsx"), 'import "./native-runtime.ts";\n');
    assert.deepEqual((await checkAndroidNotes(directory)).files, ["App.tsx", "native-runtime.ts"]);
    await writeFile(join(directory, "App.tsx"), 'import "text-encoding";\n');
    await assert.rejects(checkAndroidNotes(directory), /decoder belongs only/u);
    await writeFile(
      join(directory, "App.tsx"),
      'import "react-native/Libraries/Utilities/PolyfillFunctions";\n',
    );
    await assert.rejects(checkAndroidNotes(directory), /non-native\/private surface/u);
    await writeFile(join(directory, "App.tsx"), 'import "@powersync/web";\n');
    await assert.rejects(checkAndroidNotes(directory), /non-native\/private surface/u);
    await writeFile(join(directory, "App.tsx"), 'import "./native-runtime-extra.ts";\n');
    await writeFile(join(directory, "native-runtime-extra.ts"), "export const invalid = true;\n");
    await assert.rejects(checkAndroidNotes(directory), /escaped its fixture/u);
    await writeFile(join(directory, "App.tsx"), 'import "./notes/missing.ts";\n');
    await assert.rejects(checkAndroidNotes(directory));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
