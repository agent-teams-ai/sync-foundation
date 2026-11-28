import { UpdateType } from "@powersync/common";
import type { CommonPowerSyncDatabase } from "@powersync/common";
import { settleUpload } from "../application/use-cases/settle-upload.js";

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
    if (
      transaction.crud.length !== 1 ||
      entry === undefined ||
      entry.table !== options.table ||
      entry.op !== UpdateType.PUT ||
      entry.opData === undefined
    ) {
      throw new Error("Unrecognized command transaction; leave it pending");
    }
    const command = options.decode(entry.id, entry.opData);
    await settleUpload(
      { command, complete: () => transaction.complete() },
      {
        submit: options.submit,
        persistReceipt: (value, receipt) => options.persistReceipt(database, value, receipt),
      },
    );
  };
}
