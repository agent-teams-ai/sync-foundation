import { declareModule } from "@get-modular/assembly";
import { PowerSyncConnectorContract } from "./command-upload.contracts.js";

export const declaration = declareModule({
  moduleId: "sync-foundation/command-upload",
  implementationId: "sync-foundation/powersync-upload",
  owner: { authority: "agent-teams-sync-foundation", path: ["command-upload"] },
  provides: [PowerSyncConnectorContract.provide()],
  slots: [],
});
