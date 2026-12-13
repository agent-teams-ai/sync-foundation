import { Workbox } from "workbox-window";
import { BrowserFailure } from "./browser-credentials.ts";
import type { BrowserIssue } from "./browser-contracts.ts";

/** Workbox owns the asset shell; the app supplies the existing scope close. */
export function createBrowserShell(notify: () => void, report: (issue: BrowserIssue) => void) {
  let assetsReady = false;
  let updateAvailable = false;
  let registration: ServiceWorkerRegistration | undefined;
  let requestedWorker: ServiceWorker | undefined;

  function registerShell(): Workbox | undefined {
    if (!("serviceWorker" in navigator)) { report("browser.assets-unavailable"); return undefined; }
    const worker = new Workbox("/sw.js", { scope: "/", type: "classic" });
    const offerUpdate = () => { updateAvailable = true; notify(); };
    worker.addEventListener("installed", (event) => {
      // Match the upstream prompt registration's external-update handling.
      if (event.isUpdate === undefined && event.isExternal === true) { offerUpdate(); }
      else if (event.isUpdate !== true && !updateAvailable) { assetsReady = true; notify(); }
    });
    worker.addEventListener("waiting", offerUpdate);
    worker.addEventListener("controlling", () => {
      // A first install or another tab's activation cannot discard this editor.
      if (navigator.serviceWorker.controller === requestedWorker) { globalThis.location.reload(); }
    });
    void worker.register({ immediate: true }).then((value) => {
      registration = value;
      if (value?.active !== undefined && value.active !== null) { assetsReady = true; notify(); }
      return value;
    }).catch(() => { report("browser.assets-unavailable"); });
    return worker;
  }

  const worker = registerShell();
  const unavailable = (): never => {
    report("browser.update-unavailable");
    throw new BrowserFailure("browser.update-unavailable");
  };
  return {
    state: () => ({ assetsReady, updateAvailable }),
    async checkForUpdate() {
      if (registration === undefined || worker === undefined) { return unavailable(); }
      await worker.update();
    },
    async applyUpdate(close: () => Promise<void>) {
      const waiting = registration?.waiting;
      if (!updateAvailable || worker === undefined || waiting === null || waiting === undefined) { return unavailable(); }
      await close();
      if (registration?.waiting !== waiting || waiting.state !== "installed") { return unavailable(); }
      requestedWorker = waiting;
      worker.messageSkipWaiting();
    },
  };
}
