import { implement } from "@get-modular/assembly";
import type { PowerSyncBackendConnector } from "@powersync/common";
import { PowerSyncConnectorContract } from "./command-upload.contracts.js";
import type { SyncCapabilities } from "./command-upload.contracts.js";
import { declaration } from "./command-upload.declaration.js";
import { createPowerSyncConnector, createRoutedPowerSyncConnector } from "./connector.js";
import type { PowerSyncConnectorOptions, RoutedPowerSyncConnectorOptions } from "./connector.js";

export function createUploadEntry(createConnector: () => PowerSyncBackendConnector) {
  return implement<SyncCapabilities>()(declaration, () => {
    const connector = createConnector();
    return Promise.resolve({
      instance: connector,
      capabilities: { [PowerSyncConnectorContract.id]: connector },
    });
  });
}

/** One owner-selected connector entry; grouping is optional. */
export function createPowerSyncEntry<Command, Receipt>(options: PowerSyncConnectorOptions<Command, Receipt>) {
  return createUploadEntry(() => createPowerSyncConnector(options));
}

export function createRoutedPowerSyncEntry(options: RoutedPowerSyncConnectorOptions) {
  return createUploadEntry(() => createRoutedPowerSyncConnector(options));
}
