import { input } from "@get-modular/assembly";
import type { SyncHostCapabilities } from "../features/command-upload/composition/command-upload.contracts.js";
import { uploadHostDeclaration } from "./upload-host.declaration.js";

export const powerSyncHostInput = input<SyncHostCapabilities>()(uploadHostDeclaration);
