import { group } from "@get-modular/assembly";
import type { PowerSyncConnectorOptions } from "./connector.js";
import { createUploadEntry } from "./command-upload.module.js";

export function createPowerSyncGroup<Command, Receipt>(
  options: PowerSyncConnectorOptions<Command, Receipt>,
) {
  return group("command-upload", [createUploadEntry(options)]);
}
