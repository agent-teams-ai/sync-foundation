import { implement } from "@get-modular/assembly";
import { createPowerSyncConnector } from "./connector.js";
import type { PowerSyncConnectorOptions } from "./connector.js";
import { PowerSyncConnectorContract } from "./command-upload.contracts.js";
import type { SyncCapabilities } from "./command-upload.contracts.js";
import { declaration } from "./command-upload.declaration.js";

export function createUploadEntry<Command, Receipt>(
  options: PowerSyncConnectorOptions<Command, Receipt>,
) {
  return implement<SyncCapabilities>()(declaration, () => {
    const connector = createPowerSyncConnector(options);
    return Promise.resolve({
      instance: connector,
      capabilities: { [PowerSyncConnectorContract.id]: connector },
    });
  });
}
