import type { CommandUpload, PendingUpload } from "@agent-teams/sync-contracts";

/** The upstream queue is the sole retry owner. Never acknowledge an unknown result. */
export async function settleUpload<Command, Receipt>(
  pending: PendingUpload<Command>,
  owner: CommandUpload<Command, Receipt>,
): Promise<void> {
  const command = pending.command;
  const receipt = await owner.submit(command);
  await owner.persistReceipt(command, receipt);
  await pending.complete();
}
