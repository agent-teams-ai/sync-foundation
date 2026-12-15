import { createUpdateRuntime } from "live-module-updates";
import type { CandidateDescription, Head, PreparationPort, PublicationReceipt, PublicationRequest, UpdateAuthority } from "live-module-updates";
import type { SyncOperation, SyncOperationResult } from "@agent-teams/sync-foundation/live";

export function candidate(generationId: string, revision = "1"): CandidateDescription {
  return {
    generationId, closureId: `fixture/sync-upload/${generationId}`,
    contract: { id: "fixture/sync-upload", revision }, profile: "cooperative-operation-v1",
  };
}

export const domainId = "fixture/sync-upload";
function binding(request: PublicationRequest) { return JSON.stringify(request); }

export function createAuthority() {
  let head: Head = { generationId: "A", revision: "head/1" };
  const receipts = new Map<string, PublicationReceipt>();
  const published = Promise.withResolvers<void>();
  const basis = "schema/1";
  const authority: UpdateAuthority = {
    read: () => ({ domainId, head: { ...head }, basis }),
    publish(request) {
      const previous = receipts.get(request.attemptId);
      if (previous !== undefined) {
        return binding(previous.request) === binding(request)
          ? structuredClone(previous)
          : { status: "refused", request, reason: "attempt-payload-mismatch" };
      }
      const previousHead = { ...head };
      if (request.domainId !== domainId || request.basis !== basis ||
          request.expectedHead.generationId !== head.generationId || request.expectedHead.revision !== head.revision) {
        const receipt: PublicationReceipt = { status: "rejected", request: structuredClone(request), previousHead, reason: "stale-basis" };
        receipts.set(request.attemptId, receipt);
        return structuredClone(receipt);
      }
      head = { generationId: request.candidate.generationId, revision: `head/${request.attemptId}` };
      receipts.set(request.attemptId, { status: "committed", request: structuredClone(request), previousHead, head: { ...head } });
      published.resolve();
      return { status: "unknown" }; // The committed publication acknowledgement is deliberately lost.
    },
    lookup(request) {
      const receipt = receipts.get(request.attemptId);
      return receipt !== undefined && binding(receipt.request) === binding(request)
        ? { status: "known", receipt: structuredClone(receipt) }
        : { status: "unknown" };
    },
  };
  return { authority, published };
}

/** Shared finite TEST bootstrap; the caller retains database and receiver ownership. */
export async function openSyncTestRuntime(
  authority: UpdateAuthority,
  preparation: PreparationPort<readonly [SyncOperation], SyncOperationResult>,
) {
  const initial = preparation.open({ domainId, request: { attemptId: "initial", candidate: candidate("A") }, baseline: authority.read() });
  try {
    const prepared = await initial.prepare();
    return createUpdateRuntime({
      domainId, authority, preparation,
      initial: { candidate: candidate("A"), invoke: prepared.invoke, release: initial.close },
      compatibility: { check: ({ candidate: proposed }) => proposed.contract.id === domainId && proposed.contract.revision === "1"
        ? { status: "compatible" } : { status: "refused", reason: "schema-incompatible" } },
      limits: { maxAttempts: 4, maxCandidates: 2, maxRetainedPredecessors: 2, maxActiveWork: 8 },
    });
  } catch (error) { await initial.close(); throw error; }
}
