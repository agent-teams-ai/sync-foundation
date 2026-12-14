import { implement } from "@get-modular/assembly";
import type { PowerSyncBackendConnector } from "@powersync/common";
import { PowerSyncConnectorContract } from "./command-upload.contracts.js";
import type { SyncCapabilities, SyncHostCapabilities } from "./command-upload.contracts.js";
import { declaration, routedDeclaration } from "./command-upload.declaration.js";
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

/** The reusable entry has no captured Host options. Each run supplies its ports. */
export const routedPowerSyncEntry = implement<SyncHostCapabilities>()(routedDeclaration, ({ host }) => {
  const connector = createRoutedPowerSyncConnector(host);
  return Promise.resolve({ instance: connector, capabilities: { [PowerSyncConnectorContract.id]: connector } });
});
