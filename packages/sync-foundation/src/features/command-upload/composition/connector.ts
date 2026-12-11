import type { PowerSyncBackendConnector } from "@powersync/common";
import { createPowerSyncUploader } from "../adapters/powersync-upload.js";
import type { PowerSyncUploadOptions } from "../adapters/powersync-upload.js";

export interface PowerSyncConnectorOptions<Command, Receipt>
  extends PowerSyncUploadOptions<Command, Receipt> {
  readonly fetchCredentials: PowerSyncBackendConnector["fetchCredentials"];
}

export function createPowerSyncConnector<Command, Receipt>(
  options: PowerSyncConnectorOptions<Command, Receipt>,
): PowerSyncBackendConnector {
  return {
    fetchCredentials: () => options.fetchCredentials(),
    uploadData: createPowerSyncUploader(options),
  };
}

export { createPowerSyncUploader };
export type { PowerSyncUploadOptions };
export { UnsupportedCommandTransactionError } from "../adapters/unsupported-command-transaction.js";
export type { UnsupportedCommandTransactionReason } from "../adapters/unsupported-command-transaction.js";
