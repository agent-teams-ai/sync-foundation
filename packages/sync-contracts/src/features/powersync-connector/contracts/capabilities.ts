import { defineContract } from "@get-modular/assembly";
import type { CapabilitiesOf } from "@get-modular/assembly";
import type { PowerSyncBackendConnector } from "@powersync/common";
import type { RoutedPowerSyncConnectorOptions } from "../../../powersync.js";

export const PowerSyncConnectorContract = defineContract<PowerSyncBackendConnector>()({
  id: "sync-foundation/powersync-connector",
  revision: 1,
});
export interface SyncCapabilities extends CapabilitiesOf<typeof PowerSyncConnectorContract> {}

/** Owner-supplied ports for one independently prepared connector run. */
export const PowerSyncHostContract = defineContract<RoutedPowerSyncConnectorOptions>()({
  id: "sync-foundation/powersync-host",
  revision: 1,
});
export interface SyncHostCapabilities extends SyncCapabilities, CapabilitiesOf<typeof PowerSyncHostContract> {}
