import { assemblyFor } from "@get-modular/assembly";
import type { ModuleEntry } from "@get-modular/assembly";
import type { ModuleDeclaration } from "@get-modular/core";
import type { Resources } from "@get-modular/resources";
import type { CommonPowerSyncDatabase, PowerSyncBackendConnector } from "@powersync/common";
import type { CandidateDescription, PreparationPort } from "live-module-updates";
import { createResourcesPreparation } from "live-module-updates/resources";
import type { SyncCapabilities } from "../features/command-upload/composition/command-upload.contracts.js";

export type SyncUploadEntry = ModuleEntry<SyncCapabilities, ModuleDeclaration, PowerSyncBackendConnector>;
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
  load: (candidate: CandidateDescription, resources: Resources) => SyncUploadEntry | PromiseLike<SyncUploadEntry>,
): PreparationPort<readonly [SyncOperation], SyncOperationResult> {
  let uploading = false;
  return createResourcesPreparation(async ({ request }, resources) => {
    const entry = await load(request.candidate, resources);
    const plan = await assemblyFor<SyncCapabilities>().prepare({
      profileId: "sync-foundation/live-upload",
      modules: [entry],
      roots: { connector: entry },
    });
    if (plan.status !== "prepared") {
      throw new Error("Sync generation composition refused", { cause: plan });
    }
    const built = await plan.prepared.run({ signal: resources.signal, scope: resources });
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
