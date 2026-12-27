import type { Assembly, ModuleEntry, NoScope } from "@get-modular/assembly";
import type { Resources } from "@get-modular/resources";
import type { PowerSyncBackendConnector } from "@powersync/common";
import type { SyncHostCapabilities } from "../features/command-upload/composition/command-upload.contracts.js";
import { routedPowerSyncEntry } from "../features/command-upload/composition/command-upload.module.js";
import { powerSyncHostInput } from "./upload-host.inputs.js";

type UploadDeclaration = typeof routedPowerSyncEntry.declaration;
/** Compatible generations retain the exact logical declaration and required slot. */
export type SyncUploadEntry =
  | ModuleEntry<SyncHostCapabilities, UploadDeclaration, PowerSyncBackendConnector, NoScope>
  | ModuleEntry<SyncHostCapabilities, UploadDeclaration, PowerSyncBackendConnector, Resources>;

const uploadProfile = { profileId: "sync-foundation/upload", inputs: { host: powerSyncHostInput } };

function prepareCompatibleEntry(api: Assembly<SyncHostCapabilities>, entry: SyncUploadEntry) {
  return api.prepare({
    ...uploadProfile,
    modules: [entry],
    roots: { connector: entry },
  });
}

function preparePureEntry(api: Assembly<SyncHostCapabilities>, entry: typeof routedPowerSyncEntry) {
  return api.prepare({
    ...uploadProfile,
    modules: [entry],
    roots: { connector: entry },
  });
}

/** One declared-input root; retain purity for a statically pure selection.
 * A possible Resources entry makes the scope required, including a real union.
 */
export function prepareSyncUpload(api: Assembly<SyncHostCapabilities>, entry?: typeof routedPowerSyncEntry): ReturnType<typeof preparePureEntry>;
export function prepareSyncUpload(api: Assembly<SyncHostCapabilities>, entry: SyncUploadEntry): ReturnType<typeof prepareCompatibleEntry>;
export function prepareSyncUpload(api: Assembly<SyncHostCapabilities>, entry?: SyncUploadEntry) {
  return entry === undefined ? preparePureEntry(api, routedPowerSyncEntry) : prepareCompatibleEntry(api, entry);
}
