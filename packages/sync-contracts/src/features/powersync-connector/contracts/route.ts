import type { CommonPowerSyncDatabase, PowerSyncBackendConnector } from "@powersync/common";

/** Internal route identity shared by the optional contract and adapter closure. */
export const settleRoute = Symbol("PowerSync command route");

/** Opaque typed owner binding; construct with createPowerSyncCommandRoute. */
export interface PowerSyncCommandRoute {
  readonly table: string;
  readonly [settleRoute]: (
    database: CommonPowerSyncDatabase,
    requestId: string,
    payload: unknown,
    complete: () => Promise<void>,
  ) => Promise<void>;
}

/** Borrowed Host ports, not a registry, provider instance or durable queue. */
export interface RoutedPowerSyncConnectorOptions {
  readonly routes: readonly PowerSyncCommandRoute[];
  readonly fetchCredentials: PowerSyncBackendConnector["fetchCredentials"];
}
