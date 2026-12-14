import type { PowerSyncBackendConnector } from "@powersync/common";
import type { RoutedPowerSyncConnectorOptions } from "@agent-teams/sync-contracts/powersync";
import {
  createPowerSyncCommandRoute,
  createPowerSyncUploader,
  createRoutedPowerSyncUploader,
} from "../adapters/powersync-upload.js";
import type { PowerSyncCommandRoute, PowerSyncUploadOptions } from "../adapters/powersync-upload.js";

export interface PowerSyncConnectorOptions<Command, Receipt>
  extends PowerSyncUploadOptions<Command, Receipt> {
  readonly fetchCredentials: PowerSyncBackendConnector["fetchCredentials"];
}

export type { RoutedPowerSyncConnectorOptions } from "@agent-teams/sync-contracts/powersync";

export function createPowerSyncConnector<Command, Receipt>(
  options: PowerSyncConnectorOptions<Command, Receipt>,
): PowerSyncBackendConnector {
  return {
    fetchCredentials: options.fetchCredentials.bind(options),
    uploadData: createPowerSyncUploader(options),
  };
}

export function createRoutedPowerSyncConnector(
  options: RoutedPowerSyncConnectorOptions,
): PowerSyncBackendConnector {
  return {
    fetchCredentials: options.fetchCredentials.bind(options),
    uploadData: createRoutedPowerSyncUploader(options.routes),
  };
}

export { createPowerSyncCommandRoute, createPowerSyncUploader, createRoutedPowerSyncUploader };
export type { PowerSyncCommandRoute, PowerSyncUploadOptions };
export { UnsupportedCommandTransactionError } from "../adapters/unsupported-command-transaction.js";
export type { UnsupportedCommandTransactionReason } from "../adapters/unsupported-command-transaction.js";
