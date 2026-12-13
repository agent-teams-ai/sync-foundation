import { app, BrowserWindow, session } from "electron";
import { isAbsolute, join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";

const partition = "persist:sync-notes";
interface DesktopConfig {
  readonly origin: string;
  readonly url: string;
  readonly profile: string;
  readonly offline: boolean;
}

function config(): DesktopConfig {
  const url = new URL(process.env.SYNC_DESKTOP_URL ?? "");
  const profile = process.env.SYNC_DESKTOP_PROFILE;
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" ||
      url.port === "" || url.username !== "" || url.password !== "" ||
      url.pathname !== "/browser.html" || url.search !== "" || url.hash !== "" ||
      profile === undefined || !isAbsolute(profile)) {
    throw new Error("Use a fixed loopback Notes page URL and an existing absolute profile directory");
  }
  return { origin: url.origin, url: url.href, profile, offline: process.env.SYNC_DESKTOP_OFFLINE === "1" };
}

async function bindProfile(input: DesktopConfig) {
  const file = join(input.profile, "sync-desktop-origin");
  try { await writeFile(file, input.origin + "\n", { flag: "wx", mode: 0o600 }); }
  catch (failure) {
    if (!(failure instanceof Error && "code" in failure && failure.code === "EEXIST")) { throw failure; }
    if (await readFile(file, "utf8") !== input.origin + "\n") {
      throw new Error("Desktop profile belongs to a different origin", { cause: failure });
    }
  }
}

async function start(input: DesktopConfig) {
  await app.whenReady();
  await bindProfile(input);
  const storage = session.fromPartition(partition);
  storage.setPermissionRequestHandler((_contents, _permission, callback) => { callback(false); });
  storage.setPermissionCheckHandler(() => false);
  if (input.offline) { storage.enableNetworkEmulation({ offline: true }); }
  const window = new BrowserWindow({
    width: 900, height: 760,
    webPreferences: { session: storage, nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (details) => {
    if (new URL(details.url).origin !== input.origin) { details.preventDefault(); }
  });
  window.webContents.on("will-redirect", (details) => {
    if (new URL(details.url).origin !== input.origin) { details.preventDefault(); }
  });
  await window.loadURL(input.url);
}

async function main() {
  try {
    const input = config();
    app.setPath("userData", input.profile);
    app.setPath("sessionData", input.profile);
    if (!app.requestSingleInstanceLock()) { throw new Error("Desktop profile is already open"); }
    app.on("window-all-closed", () => { app.quit(); });
    await start(input);
  } catch (failure) {
    // This disposable Host has no bearer or credentials in its startup config.
    const message = failure instanceof Error ? failure.message : "Unknown startup error";
    process.stderr.write("Sync desktop startup refused or failed: " + message + "\n");
    app.exit(1);
  }
}

// Electron emits ready only after the ESM entry module has finished loading.
// Configure paths and lock synchronously in main, then let the module finish
// while main owns the asynchronous ready/startup sequence and its failures.
void main();
