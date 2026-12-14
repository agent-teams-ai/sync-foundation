import { assemblyFor } from "@get-modular/assembly";
import type { Resources } from "@get-modular/resources";
import type { CommonPowerSyncDatabase, PowerSyncBackendConnector } from "@powersync/common";
import type { CandidateDescription, PreparationPort } from "live-module-updates";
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
