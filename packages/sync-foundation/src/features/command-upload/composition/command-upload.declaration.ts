import { declareModule } from "@get-modular/assembly";
import { required } from "@get-modular/core";
import { PowerSyncConnectorContract, PowerSyncHostContract } from "./command-upload.contracts.js";

export const declaration = declareModule({
  moduleId: "sync-foundation/command-upload",
  implementationId: "sync-foundation/powersync-upload",
  owner: { authority: "agent-teams-sync-foundation", path: ["command-upload"] },
  provides: [PowerSyncConnectorContract.provide()],
  slots: [],
});

/** Different declaration shape from the fixed-options compatibility entry. */
export const routedDeclaration = declareModule({
  moduleId: "sync-foundation/command-upload",
  implementationId: "sync-foundation/powersync-upload-input",
  owner: { authority: "agent-teams-sync-foundation", path: ["command-upload"] },
  provides: [PowerSyncConnectorContract.provide()],
  slots: [PowerSyncHostContract.slot("host", required())],
});
