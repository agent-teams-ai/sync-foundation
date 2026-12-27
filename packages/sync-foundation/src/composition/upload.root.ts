import type { Assembly } from "@get-modular/assembly";
import type { SyncHostCapabilities } from "../features/command-upload/composition/command-upload.contracts.js";
import { routedPowerSyncEntry } from "../features/command-upload/composition/command-upload.module.js";
import { powerSyncHostInput } from "./upload-host.inputs.js";

/** Compatible generations retain the exact logical declaration and required slot. */
export type SyncUploadEntry = typeof routedPowerSyncEntry;

/** One declared-input root, shared by static and finite live Hosts. */
export function prepareSyncUpload(api: Assembly<SyncHostCapabilities>, entry: SyncUploadEntry = routedPowerSyncEntry) {
  return api.prepare({
    profileId: "sync-foundation/upload",
    modules: [entry],
    roots: { connector: entry },
    inputs: { host: powerSyncHostInput },
  });
}
