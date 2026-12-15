import { declareModule } from "@get-modular/assembly";
import { PowerSyncHostContract } from "../features/command-upload/composition/command-upload.contracts.js";

export const uploadHostDeclaration = declareModule({
  moduleId: "sync-foundation/upload-host",
  implementationId: "sync-foundation/upload-host/borrowed",
  owner: { authority: "agent-teams-sync-foundation", path: ["command-upload", "host"] },
  provides: [PowerSyncHostContract.provide()],
  slots: [],
});
