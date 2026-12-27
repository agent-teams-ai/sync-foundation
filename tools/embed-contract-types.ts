import assert from "node:assert/strict";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

const workspace = resolve(import.meta.dirname, "..");
const source = join(workspace, "packages/sync-contracts/dist");
const destination = join(workspace, "packages/sync-foundation/dist/contracts");
const sdkDist = join(workspace, "packages/sync-foundation/dist");
await rm(destination, { recursive: true, force: true });
await mkdir(destination, { recursive: true });

async function copyDeclarations(directory: string, prefix = ""): Promise<void> {
  for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
    const path = join(prefix, entry.name);
    assert.ok(!entry.isSymbolicLink(), "contract declarations must not redirect outside the package");
    if (entry.isDirectory()) {
      await copyDeclarations(directory, path);
    } else if (entry.isFile() && (entry.name.endsWith(".d.ts") || entry.name.endsWith(".js"))) {
      const target = join(destination, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, await readFile(join(directory, path)));
    }
  }
}

await copyDeclarations(source);
await readFile(join(destination, "get-modular.js"));
await readFile(join(destination, "get-modular.d.ts"));
await readFile(join(destination, "powersync.js"));
await readFile(join(destination, "powersync.d.ts"));
const contractIndex = join(destination, "index.d.ts");
await readFile(contractIndex);
const contractModule = join(destination, "index.js");

async function rewriteDeclarations(directory: string, prefix = ""): Promise<void> {
  for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
    const path = join(prefix, entry.name);
    if (entry.isDirectory()) {
      await rewriteDeclarations(directory, path);
    } else if (entry.isFile() && (entry.name.endsWith(".d.ts") || entry.name.endsWith(".js"))) {
      const absolute = join(directory, path);
      const original = await readFile(absolute, "utf8");
      const relativeIndex = relative(dirname(absolute), contractModule).split(sep).join("/");
      const specifier = relativeIndex.startsWith(".") ? relativeIndex : "./" + relativeIndex;
      const gmIndex = specifier.replace(/index\.js$/u, "get-modular.js");
      const updated = original.replaceAll('"@agent-teams/sync-contracts/get-modular"', '"' + gmIndex + '"')
        .replaceAll('"@agent-teams/sync-contracts/powersync"', '"' + specifier.replace(/index\.js$/u, "powersync.js") + '"')
        .replaceAll('"@agent-teams/sync-contracts"', '"' + specifier + '"');
      assert.ok(!updated.includes("@agent-teams/sync-contracts"),
        "published declarations must not reference the private workspace package");
      if (updated !== original) { await writeFile(absolute, updated); }
    }
  }
}

await rewriteDeclarations(sdkDist);
process.stdout.write("Embedded independently authored semantic and GM contracts into the public SDK\n");
