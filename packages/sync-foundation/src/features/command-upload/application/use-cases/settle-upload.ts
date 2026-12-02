import type { CommandUpload, PendingUpload } from "@agent-teams/sync-contracts";

/** The upstream queue is the sole retry owner. Never acknowledge an unknown result. */
export async function settleUpload<Command, Receipt>(
  pending: PendingUpload<Command>,
  owner: CommandUpload<Command, Receipt>,
): Promise<void> {
  const receipt = await owner.submit(pending.command);
  await owner.persistReceipt(pending.command, receipt);
  await pending.complete();
}
