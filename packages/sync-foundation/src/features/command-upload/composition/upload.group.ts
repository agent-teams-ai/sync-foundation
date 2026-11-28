import { declareModule, group, implement } from "@get-modular/assembly";
import { createPowerSyncConnector } from "./connector.js";
import type { PowerSyncConnectorOptions } from "./connector.js";
import { PowerSyncConnectorContract } from "./upload.contracts.js";
import type { SyncCapabilities } from "./upload.contracts.js";

const declaration = declareModule({
  moduleId: "sync-foundation/command-upload",
  implementationId: "sync-foundation/powersync-upload",
  owner: { authority: "agent-teams-sync-foundation", path: ["command-upload"] },
  provides: [PowerSyncConnectorContract.provide()],
  slots: [],
});

export function createPowerSyncGroup<Command, Receipt>(
  options: PowerSyncConnectorOptions<Command, Receipt>,
) {
  const entry = implement<SyncCapabilities>()(declaration, async () => {
    const connector = createPowerSyncConnector(options);
    return {
      instance: connector,
      capabilities: { [PowerSyncConnectorContract.id]: connector },
    };
  });
  return group("command-upload", [entry]);
}
