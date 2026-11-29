/** Safe structural reasons; none includes queue payload, identity or credentials. */
export type UnsupportedCommandTransactionReason =
  | "cardinality"
  | "table"
  | "operation"
  | "missing-payload";

/** An unsupported native transaction stays pending without owner submission. */
export class UnsupportedCommandTransactionError extends Error {
  readonly code = "sync.command-upload.unsupported-transaction";
  readonly reason: UnsupportedCommandTransactionReason;

  constructor(reason: UnsupportedCommandTransactionReason) {
    super("Unsupported command transaction; original queue entry remains pending.");
    this.name = "UnsupportedCommandTransactionError";
    this.reason = reason;
  }
}
