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

/** One owner-admitted insert per native transaction in the initial profile. */
export function createPowerSyncUploader<Command, Receipt>(
  options: PowerSyncUploadOptions<Command, Receipt>,
): (database: CommonPowerSyncDatabase) => Promise<void> {
  return async (database) => {
    const transaction = await database.getNextCrudTransaction();
    if (transaction === null) { return; }
    const entry = transaction.crud[0];
    if (transaction.crud.length !== 1 || entry === undefined) {
      throw new UnsupportedCommandTransactionError("cardinality");
    }
    if (entry.table !== options.table) {
      throw new UnsupportedCommandTransactionError("table");
    }
    if (entry.op !== UpdateType.PUT) {
      throw new UnsupportedCommandTransactionError("operation");
    }
    if (entry.opData === undefined) {
      throw new UnsupportedCommandTransactionError("missing-payload");
    }
    const command = options.decode(entry.id, entry.opData);
    await settleUpload(
      { command, complete: () => transaction.complete() },
      {
        submit: (value) => options.submit(value),
        persistReceipt: (value, receipt) => options.persistReceipt(database, value, receipt),
      },
    );
  };
}
