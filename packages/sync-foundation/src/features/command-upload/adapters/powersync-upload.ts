import { UpdateType } from "@powersync/common";
import type { CommonPowerSyncDatabase } from "@powersync/common";
import { settleUpload } from "../application/use-cases/settle-upload.js";
import { UnsupportedCommandTransactionError } from "./unsupported-command-transaction.js";

export interface PowerSyncUploadOptions<Command, Receipt> {
  readonly table: string;
  readonly decode: (requestId: string, payload: unknown) => Command;
  readonly submit: (command: Command) => Promise<Receipt>;
  readonly persistReceipt: (
    database: CommonPowerSyncDatabase,
    command: Command,
    receipt: Receipt,
  ) => Promise<void>;
}

const settleRoute = Symbol("PowerSync command route");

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

/** Capture one typed owner without erasing the relationship between command and receipt. */
export function createPowerSyncCommandRoute<Command, Receipt>(
  options: PowerSyncUploadOptions<Command, Receipt>,
): PowerSyncCommandRoute {
  return Object.freeze({
    table: options.table,
    async [settleRoute](database, requestId, payload, complete) {
      const command = options.decode(requestId, payload);
      await settleUpload(
        { command, complete },
        {
          submit: (value) => options.submit(value),
          persistReceipt: (value, receipt) => options.persistReceipt(database, value, receipt),
        },
      );
    },
  } satisfies PowerSyncCommandRoute);
}

function routeByTable(routes: readonly PowerSyncCommandRoute[]): ReadonlyMap<string, PowerSyncCommandRoute> {
  const byTable = new Map<string, PowerSyncCommandRoute>();
  if (routes.length === 0) { throw new Error("PowerSync requires at least one command route"); }
  for (const route of routes) {
    if (typeof route[settleRoute] !== "function") {
      throw new Error("PowerSync command routes must be created by the SDK factory");
    }
    if (route.table.trim().length === 0 || byTable.has(route.table)) {
      throw new Error("PowerSync command route tables must be nonempty and unique");
    }
    byTable.set(route.table, route);
  }
  return byTable;
}

/** One fixed Host composition owns the native FIFO; never skip a refused head. */
export function createRoutedPowerSyncUploader(
  routes: readonly PowerSyncCommandRoute[],
): (database: CommonPowerSyncDatabase) => Promise<void> {
  const byTable = routeByTable(routes);
  return async (database) => {
    const transaction = await database.getNextCrudTransaction();
    if (transaction === null) { return; }
    const entry = transaction.crud[0];
    if (transaction.crud.length !== 1 || entry === undefined) {
      throw new UnsupportedCommandTransactionError("cardinality");
    }
    const route = byTable.get(entry.table);
    if (route === undefined) {
      throw new UnsupportedCommandTransactionError("table");
    }
    if (entry.op !== UpdateType.PUT) {
      throw new UnsupportedCommandTransactionError("operation");
    }
    if (entry.opData === undefined) {
      throw new UnsupportedCommandTransactionError("missing-payload");
    }
    await route[settleRoute](database, entry.id, entry.opData, () => transaction.complete());
  };
}

/** The original one-table API delegates to exactly the same native queue owner. */
export function createPowerSyncUploader<Command, Receipt>(
  options: PowerSyncUploadOptions<Command, Receipt>,
): (database: CommonPowerSyncDatabase) => Promise<void> {
  return createRoutedPowerSyncUploader([createPowerSyncCommandRoute(options)]);
}
