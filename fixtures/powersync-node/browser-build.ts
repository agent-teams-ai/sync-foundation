import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir, realpath, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { extname, isAbsolute, join, relative, resolve as resolvePath, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build, send } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const source = fileURLToPath(new URL(".", import.meta.url));
const maximumAssetBytes = 8 * 1024 * 1024;
const maximumPrecacheBytes = 24 * 1024 * 1024;

export interface BrowserBuildEvidence {
  readonly version: 1 | 2;
  readonly profile: "legacy" | "retention" | "multi-tab" | "recovery-only";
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
  options: { readonly profile?: "legacy" | "retention" | "multi-tab" | "recovery-only"; readonly targetId?: string; readonly diagnostics?: boolean } = {},
): Promise<BrowserBuildEvidence> {
  const profile = options.profile ?? "legacy";
  if (profile === "multi-tab" && version !== 2) { throw new Error("Multi-tab reference requires the v2 saved schema"); }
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
      syncReferenceRetentionEnabled: String(profile === "retention" || profile === "recovery-only"),
      syncReferenceRecoveryOnly: String(profile === "recovery-only"),
      syncReferenceMultiTabEnabled: String(profile === "multi-tab"),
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

const assetTypes: Readonly<Record<string, string>> = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png",
};

async function serveAsset(directory: string, req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
  let pathname: string;
  try { pathname = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname); }
  catch { res.writeHead(400).end(); return; }
  if (!pathname.startsWith("/") || pathname.includes("\0")) { res.writeHead(400).end(); return; }
  const path = await realpath(resolvePath(directory, "." + pathname));
  const contained = relative(directory, path);
  if (contained === ".." || contained.startsWith(".." + sep) || isAbsolute(contained) || !(await stat(path)).isFile()) {
    res.writeHead(404).end(); return;
  }
  // Read on each request so the existing v1 -> v2 deployment can replace assets.
  const content = await readFile(path);
  if (res.destroyed) { return; }
  // Full MIME types avoid Vite's development-only JS sourcemap transformation.
  send(req, res, content, assetTypes[extname(path)] ?? "application/octet-stream", { cacheControl: "no-store" });
}

function assetFailure(res: ServerResponse, failure: unknown) {
  if (res.destroyed || res.headersSent) { res.destroy(); return; }
  const missing = failure instanceof Error && "code" in failure && (failure.code === "ENOENT" || failure.code === "ENOTDIR");
  res.writeHead(missing ? 404 : 500).end();
}

/** The Host owns its native server; asset serving must never install process-exit handlers. */
export async function serveBrowserReference(outDir: string, handleRequest: RequestListener, options: { readonly port?: number } = {}) {
  const directory = await realpath(outDir);
  if (!(await stat(directory)).isDirectory()) { throw new Error("Browser assets must be a directory"); }
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.once("finish", () => { if (closing !== undefined) { server.closeIdleConnections(); } });
    const url = req.url ?? "/";
    if (["/credentials", "/rename", "/notes/recovery"].some((prefix) => url.startsWith(prefix))) {
      handleRequest(req, res); return;
    }
    void serveAsset(directory, req, res).catch((failure: unknown) => { assetFailure(res, failure); });
  });
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (closing !== undefined) { return closing; }
    const attempt = new Promise<void>((resolve, reject) => {
      server.close((failure) => { if (failure === undefined) { resolve(); } else { reject(failure); } });
    }).catch((failure: unknown) => {
      if (closing === attempt) { closing = undefined; }
      throw failure;
    });
    closing = attempt;
    return attempt;
  };
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(options.port ?? 4173, "127.0.0.1", () => { server.off("error", reject); resolve(); });
    });
    const address = server.address();
    if (address === null || typeof address === "string") { throw new Error("No browser reference address"); }
    return { url: "http://127.0.0.1:" + String(address.port) + "/browser.html", close };
  } catch (failure) {
    if (server.listening) {
      try { await close(); }
      catch (cleanupFailure) {
        throw new AggregateError([failure, cleanupFailure], "Browser server startup and cleanup failed", { cause: cleanupFailure });
      }
    }
    throw failure;
  }
}
