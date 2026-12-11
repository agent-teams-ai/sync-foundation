import { implement } from "@get-modular/assembly";
import type { PowerSyncBackendConnector } from "@powersync/common";
import { PowerSyncConnectorContract } from "./command-upload.contracts.js";
import type { SyncCapabilities } from "./command-upload.contracts.js";
import { declaration } from "./command-upload.declaration.js";

export function createUploadEntry(createConnector: () => PowerSyncBackendConnector) {
  return implement<SyncCapabilities>()(declaration, () => {
    const connector = createConnector();
    return Promise.resolve({
      instance: connector,
      capabilities: { [PowerSyncConnectorContract.id]: connector },
    });
  });
}
