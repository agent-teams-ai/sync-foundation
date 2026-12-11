import { group } from "@get-modular/assembly";
import { createPowerSyncConnector, createRoutedPowerSyncConnector } from "./connector.js";
import type { PowerSyncConnectorOptions, RoutedPowerSyncConnectorOptions } from "./connector.js";
import { createUploadEntry } from "./command-upload.module.js";

export function createPowerSyncGroup<Command, Receipt>(
  options: PowerSyncConnectorOptions<Command, Receipt>,
) {
  return group("command-upload", [createUploadEntry(() => createPowerSyncConnector(options))]);
}

export function createRoutedPowerSyncGroup(options: RoutedPowerSyncConnectorOptions) {
  return group("command-upload", [createUploadEntry(() => createRoutedPowerSyncConnector(options))]);
}
