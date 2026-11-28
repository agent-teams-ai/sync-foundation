import { defineContract } from "@get-modular/assembly";
import type { CapabilitiesOf } from "@get-modular/assembly";
import type { PowerSyncBackendConnector } from "@powersync/common";

export const PowerSyncConnectorContract = defineContract<PowerSyncBackendConnector>()({
  id: "sync-foundation/powersync-connector",
  revision: 1,
});
export interface SyncCapabilities extends CapabilitiesOf<typeof PowerSyncConnectorContract> {}
