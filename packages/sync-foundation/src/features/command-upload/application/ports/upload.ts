/**
 * The consumer owns its command format, authority and terminal receipt.
 * A rejected submission is retryable or uncertain and must not be acknowledged.
 */
export interface CommandUpload<Command, Receipt> {
  readonly submit: (command: Command) => Promise<Receipt>;
  readonly persistReceipt: (command: Command, receipt: Receipt) => Promise<void>;
}

/** A host must keep its scope and borrowed storage valid until settlement finishes. */
export interface PendingUpload<Command> {
  readonly command: Command;
  readonly complete: () => Promise<void>;
}
