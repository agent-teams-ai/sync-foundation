import assert from "node:assert/strict";
import { PowerSyncConnectorContract } from "@agent-teams/sync-contracts/get-modular";
import type { SyncCapabilities } from "@agent-teams/sync-contracts/get-modular";

assert.equal(PowerSyncConnectorContract.id, "sync-foundation/powersync-connector");
assert.equal(PowerSyncConnectorContract.revision, 1);
const capabilities: SyncCapabilities = {
  [PowerSyncConnectorContract.id]: {
    fetchCredentials: () => Promise.resolve(null),
    uploadData: () => Promise.resolve(),
  },
};
assert.equal(await capabilities[PowerSyncConnectorContract.id].fetchCredentials(), null);
assert.throws(() => import.meta.resolve("@agent-teams/sync-foundation"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("live-module-updates"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("@agent-teams/engineering-foundation"), { code: "ERR_MODULE_NOT_FOUND" });
