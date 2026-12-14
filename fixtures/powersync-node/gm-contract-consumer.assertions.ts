import assert from "node:assert/strict";
import { assemblyFor, declareModule, implement, input } from "@get-modular/assembly";
import { required } from "@get-modular/core";
import { PowerSyncConnectorContract, PowerSyncHostContract } from "@agent-teams/sync-contracts/get-modular";
import type { SyncHostCapabilities } from "@agent-teams/sync-contracts/get-modular";
import type { PowerSyncBackendConnector } from "@powersync/common";

assert.equal(PowerSyncConnectorContract.id, "sync-foundation/powersync-connector");
assert.equal(PowerSyncConnectorContract.revision, 1);
assert.equal(PowerSyncHostContract.id, "sync-foundation/powersync-host");
assert.equal(PowerSyncHostContract.revision, 1);
const declaration = declareModule({
  moduleId: "fixture/independent-contract-consumer",
  implementationId: "fixture/independent-contract-consumer/provider",
  owner: { authority: "sync-qualification", path: ["independent-contract"] },
  provides: [PowerSyncConnectorContract.provide()],
  slots: [PowerSyncHostContract.slot("host", required())],
});
const host = input<SyncHostCapabilities>()(declareModule({
  moduleId: "fixture/independent-host",
  implementationId: "fixture/independent-host/borrowed",
  owner: { authority: "sync-qualification", path: ["independent-contract"] },
  provides: [PowerSyncHostContract.provide()],
  slots: [],
}));
const entry = implement<SyncHostCapabilities>()(declaration, ({ host: ports }) => {
  const connector: PowerSyncBackendConnector = {
    fetchCredentials: () => ports.fetchCredentials(),
    uploadData: () => Promise.resolve(),
  };
  return Promise.resolve({ instance: connector, capabilities: { [PowerSyncConnectorContract.id]: connector } });
});
const plan = await assemblyFor<SyncHostCapabilities>().prepare({
  profileId: "fixture/independent-contract", modules: [entry], roots: { connector: entry }, inputs: { host },
});
assert.equal(plan.status, "prepared");
let reads = 0;
const built = await plan.prepared.run({ inputs: { host: { [PowerSyncHostContract.id]: {
  routes: [],
  fetchCredentials: () => { reads++; return Promise.resolve(null); },
} } } });
assert.equal(built.status, "succeeded");
assert.equal(await built.roots.connector.fetchCredentials(), null);
assert.equal(reads, 1);
assert.throws(() => import.meta.resolve("@agent-teams/sync-foundation"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("live-module-updates"), { code: "ERR_MODULE_NOT_FOUND" });
assert.throws(() => import.meta.resolve("@agent-teams/engineering-foundation"), { code: "ERR_MODULE_NOT_FOUND" });
