import { assemblyFor } from "@get-modular/assembly";
import type { Resources } from "@get-modular/resources";
import type { CommonPowerSyncDatabase, PowerSyncBackendConnector } from "@powersync/common";
import type { CandidateDescription, PreparationPort, UpdateRuntime } from "live-module-updates";
import { createResourcesPreparation } from "live-module-updates/resources";
import { PowerSyncHostContract } from "../features/command-upload/composition/command-upload.contracts.js";
import type { SyncHostCapabilities } from "../features/command-upload/composition/command-upload.contracts.js";
import type { RoutedPowerSyncConnectorOptions } from "../features/command-upload/composition/connector.js";
import { prepareSyncUpload } from "./upload.root.js";
import type { SyncUploadEntry } from "./upload.root.js";

export interface SyncUploadGeneration {
  readonly entry: SyncUploadEntry;
  readonly host: RoutedPowerSyncConnectorOptions;
}
export type SyncOperation = "fetch-credentials" | "upload";
export type SyncOperationResult =
  | { readonly kind: "credentials"; readonly credentials: Awaited<ReturnType<PowerSyncBackendConnector["fetchCredentials"]>> }
  | { readonly kind: "busy" }
  | { readonly kind: "uploaded" };

function requireSyncOperation(value: unknown): asserts value is SyncOperation {
  if (value !== "fetch-credentials" && value !== "upload") {
    throw new TypeError("Unknown Sync operation");
  }
}

/**
 * One Host-owned, borrowed database and one preparation per exclusive uploader.
 * The Host supplies already-admitted generation entries, compatibility and
 * authority. LMU owns attempts, invocation custody and release; Assembly owns
 * construction. Neither generation closes the borrowed database. This finite
 * operation adapter is not a connection manager or a second retry scheduler.
 */
export function createSyncPreparation(
  database: CommonPowerSyncDatabase,
  load: (candidate: CandidateDescription, resources: Resources) => SyncUploadGeneration | PromiseLike<SyncUploadGeneration>,
): PreparationPort<readonly [SyncOperation], SyncOperationResult> {
  let uploading = false;
  return createResourcesPreparation(async ({ request }, resources) => {
    const generation = await load(request.candidate, resources);
    const plan = await prepareSyncUpload(assemblyFor<SyncHostCapabilities>(), generation.entry);
    if (plan.status !== "prepared") {
      throw new Error("Sync generation composition refused", { cause: plan });
    }
    const built = await plan.prepared.run({
      signal: resources.signal,
      scope: resources,
      inputs: { host: { [PowerSyncHostContract.id]: generation.host } },
    });
    if (built.status !== "succeeded") {
      throw new Error("Sync generation activation failed", { cause: built });
    }
    const connector = built.roots.connector;
    return {
      async invoke(_context, operation): Promise<SyncOperationResult> {
        requireSyncOperation(operation);
        if (operation === "fetch-credentials") {
          return { kind: "credentials", credentials: await connector.fetchCredentials() };
        }
        if (uploading) { return { kind: "busy" }; }
        uploading = true;
        try {
          await connector.uploadData(database);
          return { kind: "uploaded" };
        } finally {
          uploading = false;
        }
      },
    };
  });
}

/**
 * Stable callback surface for a Host's already-connected PowerSync database.
 * LMU selects each admitted invocation. PowerSync alone schedules upload retries;
 * a refused, failed or busy invocation is never a successful native upload.
 * The Host retains database, session and receiver authority for the whole lifetime.
 * readCurrentGeneration reads that same canonical owner head, never a second
 * registry or a diagnostic LMU snapshot. This does not revoke existing tokens.
 */
export function createConnectedSyncConnector(
  database: CommonPowerSyncDatabase,
  runtime: Pick<UpdateRuntime<readonly [SyncOperation], SyncOperationResult>, "invoke">,
  readCurrentGeneration: () => string,
): PowerSyncBackendConnector {
  const invoke = runtime.invoke.bind(runtime);
  async function run(operation: SyncOperation) {
    const outcome = await invoke(operation);
    if (outcome.status !== "returned") {
      throw new Error("Live Sync invocation did not return", { cause: outcome });
    }
    return outcome;
  }
  return {
    async fetchCredentials() {
      const outcome = await run("fetch-credentials");
      if (outcome.value.kind !== "credentials") { throw new Error("Unexpected Live Sync credential result"); }
      // A returned credential is not a retained effect receipt. Do not hand
      // an old generation's response to the worker after a publication.
      if (readCurrentGeneration() !== outcome.generationId) { throw new Error("Live Sync credential generation changed"); }
      return outcome.value.credentials;
    },
    async uploadData(selectedDatabase) {
      if (selectedDatabase !== database) { throw new Error("Live Sync database mismatch"); }
      const { value: result } = await run("upload");
      if (result.kind === "busy") { throw new Error("Live Sync uploader busy"); }
      if (result.kind !== "uploaded") { throw new Error("Unexpected Live Sync upload result"); }
    },
  };
}
