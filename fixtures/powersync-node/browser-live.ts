import { createConnectedSyncConnector, createSyncPreparation } from "@agent-teams/sync-foundation/live";
import { routedPowerSyncEntry } from "@agent-teams/sync-foundation/get-modular";
import { createPowerSyncCommandRoute } from "@agent-teams/sync-foundation/powersync";
import { createBrowserFeatureClient, createBrowserStore, sharedAdmission } from "./browser-store.ts";
import { fetchCredentials, invalidateLease, rememberLease } from "./browser-credentials.ts";
import { candidate, createAuthority, openSyncTestRuntime } from "./lmu.test-support.ts";
import { createNoteAuthoritySubmission, enqueue, uploadOptions } from "./notes.ts";
import type { RenameIntent } from "./notes.ts";

async function openStore(target: string, session: string) {
  const { lease } = await fetchCredentials("owner", session, target);
  rememberLease("owner", lease);
  const store = createBrowserStore({ account: "owner", target, version: 2, multiTab: true, lease });
  await store.database.init();
  return store;
}

async function openObserver(target: string, session: string) {
  const { database, access, filename } = await openStore(target, session);
  const notes = createBrowserFeatureClient(database, access.access, { version: 2, recovery: undefined, multiTab: true, filename });
  return {
    saveDraft: notes.saveDraft,
    exportDraft: notes.exportDraft,
    async queueBytes() {
      const tx = await database.getNextCrudTransaction();
      return JSON.stringify(tx?.crud.map(entry => ({ id: entry.id, table: entry.table, op: entry.op, data: entry.opData })) ?? null);
    },
    enqueue: (intent: RenameIntent) => sharedAdmission(target, "owner", () => enqueue(database, intent)),
    notes: (id: string) => database.getAll("SELECT title, revision FROM notes WHERE id = ?", [id]),
    receipts: (id: string) => database.getAll("SELECT status FROM receipts WHERE id = ?", [id]),
    async head() { return (await database.getNextCrudTransaction())?.crud[0]?.id ?? null; },
    async close() {
      try { await notes.close(); }
      finally { access.close(); await database.close({ disconnect: false }); }
    },
  };
}

async function openProvider(target: string, aSession: string, firstId: string, revokedId: string) {
  const { database, access } = await openStore(target, aSession);
  const { authority } = createAuthority();
  const resume = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const revocationEntered = Promise.withResolvers<void>();
  const revocationResume = Promise.withResolvers<void>();
  const revocationRefused = Promise.withResolvers<void>();
  const calls: string[] = [];
  const credentials: string[] = [];
  const released: string[] = [];
  const failedReleased: string[] = [];
  const credentialBarrier = { entered: Promise.withResolvers<void>(), resume: Promise.withResolvers<void>() };
  let holdOldCredentials = false;
  let delayedCredentials: Promise<string> | undefined;
  let bSession: string | undefined;
  let lostBReceipt = false;
  const preparation = createSyncPreparation(database, async (description, resources) => {
    const generation = description.generationId;
    if (generation === "broken") {
      await resources.setup({ name: "browser-failed-preparation", setup: () => generation,
        cleanup() { failedReleased.push(generation); } });
      throw new Error("TEST compatible candidate preparation failed");
    }
    const session = generation === "A" ? aSession : bSession;
    if ((generation !== "A" && generation !== "B") || session === undefined) { throw new Error("unqualified generation"); }
    const submit = createNoteAuthoritySubmission(location.origin, session, () => {
      // The receiver, not LMU's custody lease, rejects new effects.
      if (authority.read().head.generationId === generation) {
        invalidateLease("owner", target);
        access.revoke();
      }
    });
    await resources.setup({ name: "browser-receiver", setup: () => session, cleanup() { released.push(generation); } });
    return { entry: routedPowerSyncEntry, host: {
      routes: [createPowerSyncCommandRoute(uploadOptions(async intent => {
        calls.push(generation + ":" + intent.requestId);
        const revocation = intent.requestId === revokedId;
        if (revocation) {
          revocationEntered.resolve();
          await revocationResume.promise;
        }
        const receipt = await submit(intent).catch((failure: unknown) => {
          if (revocation && access.access.current().kind === "denied") { revocationRefused.resolve(); }
          throw failure;
        });
        if (generation === "A" && intent.requestId === firstId) {
          entered.resolve();
          await resume.promise;
        }
        // Match the proven Node witness: discard a real B commit receipt at
        // the connector boundary. Browser HTTP retry must not mask the fault.
        if (generation === "B" && !lostBReceipt) {
          if (receipt !== "committed") { throw new Error("B did not commit"); }
          lostBReceipt = true;
          throw new Error("TEST lost B receipt after receiver commit");
        }
        return receipt;
      }))],
      async fetchCredentials() {
        const result = await fetchCredentials("owner", session, target);
        credentials.push(generation);
        if (generation === "A" && holdOldCredentials) {
          credentialBarrier.entered.resolve();
          await credentialBarrier.resume.promise;
        }
        return result.credentials;
      },
    } };
  });
  const runtime = await openSyncTestRuntime(authority, preparation);
  const stable = createConnectedSyncConnector(database, runtime, () => authority.read().head.generationId);
  await database.connect(stable);
  let update: ReturnType<typeof runtime.startUpdate> | undefined;
  return {
    entered: () => entered.promise,
    revocationEntered: () => revocationEntered.promise,
    releaseRevocation() { revocationResume.resolve(); },
    revocationRefused: () => revocationRefused.promise,
    releases: () => [...released],
    failedReleases: () => [...failedReleased],
    state: () => ({ connected: database.currentStatus.connected, calls: [...calls], credentials: [...credentials],
      released: [...released], lostBReceipt, generation: authority.read().head.generationId }),
    async incompatible() {
      const result = runtime.startUpdate({ attemptId: "browser-incompatible", candidate: candidate("C", "2") });
      if (result.status !== "started") { throw new Error("expected attempt"); }
      return (await result.handle.completion).planning.status;
    },
    async failedPreparation() {
      const result = runtime.startUpdate({ attemptId: "browser-failed-prepare", candidate: candidate("broken") });
      if (result.status !== "started") { throw new Error("expected attempt"); }
      return (await result.handle.completion).preparation.status;
    },
    async wrongDatabase(session: string) {
      // An actual foreign native database, not a fabricated object.
      const { lease } = await fetchCredentials("other", session, target);
      const other = createBrowserStore({ account: "other", target, version: 2, multiTab: false, lease });
      await other.database.init();
      try {
        try { await stable.uploadData(other.database); }
        catch (error) { return error instanceof Error ? error.message : "unexpected-error"; }
        return "unexpected-success";
      } finally { other.access.close(); await other.database.close(); }
    },
    async beginDelayedCredentials() {
      if (delayedCredentials !== undefined) { throw new Error("credential barrier already used"); }
      holdOldCredentials = true;
      // The same stable callback performs a real authenticated credential read.
      // Hold the successful response before LMU returns it across publication.
      delayedCredentials = stable.fetchCredentials().then(() => "unexpected-success",
        (error: unknown) => error instanceof Error ? error.message : "unexpected-error");
      await credentialBarrier.entered.promise;
    },
    async releaseDelayedCredentials() {
      if (delayedCredentials === undefined) { throw new Error("missing credential barrier"); }
      holdOldCredentials = false;
      credentialBarrier.resume.resolve();
      return delayedCredentials;
    },
    async publish(session: string) {
      bSession = session;
      update = runtime.startUpdate({ attemptId: "browser-B", candidate: candidate("B") });
      if (update.status !== "started") { throw new Error("expected attempt"); }
      const first = await update.handle.firstPublication;
      const result = await update.handle.reconcile();
      return { first: first.status, reconciled: result.publication.status };
    },
    async readCurrentCredentials() { return (await stable.fetchCredentials()) !== null; },
    release() { resume.resolve(); },
    async completed() {
      if (update?.status !== "started") { throw new Error("expected attempt"); }
      return (await update.handle.completion).publication.status;
    },
    async close() {
      resume.resolve();
      revocationResume.resolve();
      credentialBarrier.resume.resolve();
      let complete = false;
      try { await database.disconnect(); }
      finally {
        try { complete = (await runtime.close()).complete; }
        finally { access.close(); await database.close(); }
      }
      return complete;
    },
  };
}

export const liveBrowser = { openProvider, openObserver };
export type LiveBrowser = typeof liveBrowser;
Object.assign(globalThis, { liveBrowser });
