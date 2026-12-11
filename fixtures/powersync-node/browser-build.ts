import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const source = fileURLToPath(new URL(".", import.meta.url));
const maximumAssetBytes = 8 * 1024 * 1024;
const maximumPrecacheBytes = 24 * 1024 * 1024;

export interface BrowserBuildEvidence {
  readonly version: 1 | 2;
  readonly profile: "legacy" | "retention";
  readonly targetId: string;
  readonly diagnostics: boolean;
  readonly files: Readonly<Record<string, { readonly sha256: string; readonly bytes: number }>>;
  readonly precache: readonly { readonly url: string; readonly revision: string | null }[];
  readonly precacheSha256: string;
  readonly precacheBytes: number;
}

async function buildFiles(directory: string, prefix = ""): Promise<Record<string, { sha256: string; bytes: number }>> {
  const files: Record<string, { sha256: string; bytes: number }> = {};
  for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
    const path = prefix.length === 0 ? entry.name : prefix + "/" + entry.name;
    assert.ok(!entry.isSymbolicLink(), "Browser build assets must be ordinary files");
    if (entry.isDirectory()) {
      Object.assign(files, await buildFiles(directory, path));
    } else {
      assert.ok(entry.isFile());
      const bytes = await readFile(join(directory, path));
      files[path] = { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.byteLength };
    }
  }
  return files;
}

/** Workbox owns asset precaching; native PowerSync owns command retries. */
export async function buildBrowserReference(outDir: string, version: 1 | 2,
  options: { readonly profile?: "legacy" | "retention"; readonly targetId?: string; readonly diagnostics?: boolean } = {},
): Promise<BrowserBuildEvidence> {
  const profile = options.profile ?? "legacy";
  const targetId = options.targetId ?? "sync-reference-target";
  const diagnostics = options.diagnostics ?? true;
  let precache: { url: string; revision: string | null }[] = [];
  await build({
    configFile: false,
    root: source,
    publicDir: false,
    logLevel: "warn",
    define: {
      syncReferenceBuildVersion: String(version),
      syncReferenceTargetId: JSON.stringify(targetId),
      syncReferenceRetentionEnabled: String(profile === "retention"),
      syncReferenceDiagnosticsEnabled: String(diagnostics),
    },
    worker: { format: "es" },
    build: {
      outDir,
      emptyOutDir: true,
      assetsInlineLimit: 0,
      rolldownOptions: { input: join(source, "browser.html") },
    },
    plugins: [VitePWA({
      strategies: "generateSW",
      registerType: "prompt",
      injectRegister: false,
      manifest: false,
      workbox: {
        globPatterns: ["**/*.{html,js,css,wasm}"],
        maximumFileSizeToCacheInBytes: maximumAssetBytes,
        inlineWorkboxRuntime: true,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: false,
        navigateFallback: "browser.html",
        navigateFallbackAllowlist: [/^\/browser\.html$/u],
        runtimeCaching: [],
        manifestTransforms: [(entries) => {
          precache = entries.map((entry) => ({ url: entry.url, revision: entry.revision ?? null }));
          return Promise.resolve({ manifest: entries, warnings: [] });
        }],
      },
    })],
  });
  const files = await buildFiles(outDir);
  const paths = Object.keys(files).toSorted();
  assert.ok(paths.includes("browser.html") && paths.includes("sw.js"), "Built app and generated service worker are required");
  assert.ok(paths.some((path) => path.endsWith(".wasm")), "The selected SQLite WASM must be emitted");
  assert.ok(paths.some((path) => path.includes("worker") && path.endsWith(".js")), "The actual database worker must be emitted");
  const cached = new Set(precache.map((entry) => entry.url));
  let total = 0;
  for (const path of paths) {
    if (path === "sw.js" || !/\.(?:html|js|css|wasm)$/u.test(path)) { continue; }
    const file = files[path];
    assert.ok(file !== undefined && file.bytes <= maximumAssetBytes, "Every required asset fits the declared budget");
    assert.ok(cached.has(path), "Missing required precache asset: " + path);
    total += file.bytes;
  }
  assert.ok(total <= maximumPrecacheBytes, "The complete browser precache fits its finite budget");
  assert.ok(precache.every((entry) => entry.url !== "credentials" && entry.url !== "rename"));
  // Only a completely qualified build can be started by the ordinary app.
  const metadata = Buffer.from(JSON.stringify({ version, profile, targetId, diagnostics }) + "\n");
  await writeFile(join(outDir, "reference-build.json"), metadata);
  files["reference-build.json"] = { sha256: createHash("sha256").update(metadata).digest("hex"), bytes: metadata.byteLength };
  return {
    version,
    profile,
    targetId,
    diagnostics,
    files,
    precache,
    precacheSha256: createHash("sha256").update(JSON.stringify(precache)).digest("hex"),
    precacheBytes: total,
  };
}

/** Serve production assets with the disposable receiver on the same origin. */
export async function serveBrowserReference(outDir: string, api: string, options: { readonly port?: number } = {}) {
  const server = await preview({
    configFile: false,
    root: source,
    publicDir: false,
    logLevel: "warn",
    build: { outDir },
    preview: {
      host: "127.0.0.1", port: options.port ?? 4173, strictPort: true,
      headers: { "Cache-Control": "no-store" },
      proxy: { "/credentials": api, "/rename": api, "/notes/recovery": api },
    },
  });
  const address = server.httpServer.address();
  if (address === null || typeof address === "string") {
    await server.close();
    throw new Error("No browser reference address");
  }
  return {
    url: "http://127.0.0.1:" + String(address.port) + "/browser.html",
    close: () => server.close(),
  };
}
