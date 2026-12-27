import { assemblyFor, implement } from "@get-modular/assembly";
import type { ModuleEntry, NoScope } from "@get-modular/assembly";
import { scoped } from "@get-modular/resources";
import type { Resources } from "@get-modular/resources";
import type { CommonPowerSyncDatabase, PowerSyncBackendConnector } from "@powersync/common";
import {
  routedPowerSyncEntry,
  prepareSyncUpload,
  PowerSyncConnectorContract,
  PowerSyncHostContract,
} from "@agent-teams/sync-foundation/get-modular";
import type { SyncHostCapabilities } from "@agent-teams/sync-foundation/get-modular";
import { createSyncPreparation } from "@agent-teams/sync-foundation/live";
import type { RoutedPowerSyncConnectorOptions } from "@agent-teams/sync-foundation/powersync";
type Accepted<Value, Target> = [Value] extends [Target] ? true : false;

/** Compile-only public SDK scope probes; never creates a runtime owner. */
async function scopeTypeProbes(
  database: CommonPowerSyncDatabase,
  ports: RoutedPowerSyncConnectorOptions,
  owner: Resources,
  choose: boolean,
  erased: ModuleEntry<
    SyncHostCapabilities,
    typeof routedPowerSyncEntry.declaration,
    PowerSyncBackendConnector
  >,
) {
  const pure: ModuleEntry<
    SyncHostCapabilities,
    typeof routedPowerSyncEntry.declaration,
    PowerSyncBackendConnector,
    NoScope
  > = routedPowerSyncEntry;
  const resourceful = implement<SyncHostCapabilities>()(
    routedPowerSyncEntry.declaration,
    async ({ host }, { resources, signal }) => {
      await resources.setup({
        name: "typed-example",
        setup: () => Promise.resolve({}),
        cleanup: () => {},
      });
      signal.throwIfAborted();
      const connector: PowerSyncBackendConnector = {
        fetchCredentials: host.fetchCredentials,
        uploadData: async () => {},
      };
      return { instance: connector, capabilities: { [PowerSyncConnectorContract.id]: connector } };
    },
    scoped,
  );
  const actualUnion = choose ? pure : resourceful;
  createSyncPreparation(database, async () => ({ entry: pure, host: ports }));
  createSyncPreparation(database, async () => ({ entry: resourceful, host: ports }));
  createSyncPreparation(database, async () => ({ entry: actualUnion, host: ports }));
  const prepared = await prepareSyncUpload(assemblyFor<SyncHostCapabilities>(), resourceful);
  if (prepared.status === "prepared") {
    await prepared.prepared.run({
      scope: owner,
      signal: owner.signal,
      inputs: { host: { [PowerSyncHostContract.id]: ports } },
    });
  }

  const inputs = { host: { [PowerSyncHostContract.id]: ports } };
  const defaultPure = await prepareSyncUpload(assemblyFor<SyncHostCapabilities>());
  if (defaultPure.status === "prepared") {
    await defaultPure.prepared.run({ inputs });
    const missingInputs: Accepted<[], Parameters<typeof defaultPure.prepared.run>> = false;
    void missingInputs;
  }
  const explicitPure = await prepareSyncUpload(assemblyFor<SyncHostCapabilities>(), pure);
  if (explicitPure.status === "prepared") {
    await explicitPure.prepared.run({ inputs });
  }
  if (prepared.status === "prepared") {
    type RunArguments = Parameters<typeof prepared.prepared.run>;
    const invalidScopes: [
      Accepted<[{ inputs: typeof inputs }], RunArguments>,
      Accepted<[{ inputs: typeof inputs; scope: { alien: true } }], RunArguments>,
    ] = [false, false];
    void invalidScopes;
  }
  const union = await prepareSyncUpload(assemblyFor<SyncHostCapabilities>(), actualUnion);
  if (union.status === "prepared") {
    await union.prepared.run({ inputs, scope: owner });
    const missingScope: Accepted<
      [{ inputs: typeof inputs }],
      Parameters<typeof union.prepared.run>
    > = false;
    void missingScope;
  }

  type ScopedEntry = ModuleEntry<
    SyncHostCapabilities,
    typeof routedPowerSyncEntry.declaration,
    PowerSyncBackendConnector,
    Resources
  >;
  type Loader = Parameters<typeof createSyncPreparation>[1];
  const invalidEntries: [
    Accepted<typeof pure, ScopedEntry>,
    Accepted<typeof resourceful, typeof pure>,
    Accepted<typeof actualUnion, typeof pure>,
    Accepted<() => Promise<{ entry: typeof erased; host: typeof ports }>, Loader>,
    Accepted<() => Promise<typeof pure>, Loader>,
  ] = [false, false, false, false, false];
  void invalidEntries;
}
void scopeTypeProbes;
