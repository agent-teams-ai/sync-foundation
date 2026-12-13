import { group } from "@get-modular/assembly";
import type { PowerSyncConnectorOptions, RoutedPowerSyncConnectorOptions } from "./connector.js";
import { createPowerSyncEntry, createRoutedPowerSyncEntry } from "./command-upload.module.js";

export function createPowerSyncGroup<Command, Receipt>(
  options: PowerSyncConnectorOptions<Command, Receipt>,
) {
  return group("command-upload", [createPowerSyncEntry(options)]);
}

export function createRoutedPowerSyncGroup(options: RoutedPowerSyncConnectorOptions) {
  return group("command-upload", [createRoutedPowerSyncEntry(options)]);
}
