import type { CandidateDescription, Head, PublicationReceipt, PublicationRequest, UpdateAuthority } from "live-module-updates";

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

