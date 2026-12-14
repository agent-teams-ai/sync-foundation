import assert from "node:assert/strict";
import { assemblyFor, declareModule, implement } from "@get-modular/assembly";
import { PowerSyncConnectorContract } from "@agent-teams/sync-contracts/get-modular";
import type { SyncCapabilities } from "@agent-teams/sync-contracts/get-modular";
import type { PowerSyncBackendConnector } from "@powersync/common";

assert.equal(PowerSyncConnectorContract.id, "sync-foundation/powersync-connector");
assert.equal(PowerSyncConnectorContract.revision, 1);
const declaration = declareModule({
  moduleId: "fixture/independent-contract-consumer",
  implementationId: "fixture/independent-contract-consumer/provider",
  owner: { authority: "sync-qualification", path: ["independent-contract"] },
  provides: [PowerSyncConnectorContract.provide()],
  slots: [],
});
const connector: PowerSyncBackendConnector = {
  fetchCredentials: () => Promise.resolve(null),
  uploadData: () => Promise.resolve(),
};
const entry = implement<SyncCapabilities>()(declaration, () => Promise.resolve({
  instance: connector,
  capabilities: { [PowerSyncConnectorContract.id]: connector },
}));
const plan = await assemblyFor<SyncCapabilities>().prepare({
  profileId: "fixture/independent-contract", modules: [entry], roots: { connector: entry },
});
assert.equal(plan.status, "prepared");
const built = await plan.prepared.run({ signal: new AbortController().signal });
assert.equal(built.status, "succeeded");
assert.equal(built.roots.connector, connector);
assert.equal(await built.roots.connector.fetchCredentials(), null);
assert.throws(() => import.meta.resolve("@agent-teams/sync-foundation"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("live-module-updates"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("@agent-teams/engineering-foundation"), { code: "ERR_MODULE_NOT_FOUND" });
