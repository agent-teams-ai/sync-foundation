import { observeConsumerStatus, pinConsumerSession } from "@agent-teams/identity-contracts";
import type { AccountStatusEvidence, ConsumerEvidencePolicy, ConsumerResolutionOrigin, PinnedConsumerSession, ResolveSelfResponse } from "@agent-teams/identity-contracts";
import type { NotesAccess } from "./notes-client.contracts.ts";

/** Disposable consumer access only. The authenticated BFF owns transport,
 * local account mapping and durable revocation policy in an actual product. */
export interface IdentityNotesAccess {
  readonly access: NotesAccess;
  readonly pin: () => PinnedConsumerSession;
  readonly refresh: () => Promise<boolean>;
  readonly close: () => void;
}

interface IdentityAccessOptions {
  readonly response: ResolveSelfResponse;
  readonly policy: ConsumerEvidencePolicy;
  readonly origin: ConsumerResolutionOrigin;
  readonly receivedMonotonicMs: number;
  readonly observe: (pin: PinnedConsumerSession) => Promise<AccountStatusEvidence>;
}

export function createIdentityNotesAccess(options: IdentityAccessOptions): IdentityNotesAccess {
  let pin = pinConsumerSession(options.response, options.policy, options.origin, options.receivedMonotonicMs);
  let sealed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<boolean> | undefined;
  const listeners = new Set<() => void>();
  const deadline = () => Math.min(pin.proofDeadlineMonotonicMs, pin.statusDeadlineMonotonicMs);
  const notify = () => { for (const listener of listeners) { listener(); } };
  const seal = () => {
    if (sealed) { return; }
    sealed = true;
    clearTimeout(timer);
    notify();
  };
  const current = (): ReturnType<NotesAccess["current"]> => {
    const remaining = deadline() - performance.now();
    // Do not turn status evidence into a renewed wall-clock proof.
    return sealed || remaining <= 0 ? { kind: "denied" }
      : { kind: "allowed", expiresAt: Date.now() + Math.floor(remaining) };
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!sealed) {
      const remaining = deadline() - performance.now();
      if (remaining <= 0) { seal(); }
      else { timer = setTimeout(schedule, Math.ceil(remaining)); }
    }
  };
  schedule();
  const access: NotesAccess = {
    current,
    subscribe(changed) { listeners.add(changed); return () => { listeners.delete(changed); }; },
  };
  async function refreshOnce(): Promise<boolean> {
    if (current().kind !== "allowed") { seal(); return false; }
    const original = pin;
    const started = performance.now();
    try {
      const status = await options.observe(original);
      if (current().kind !== "allowed" || pin !== original) { seal(); return false; }
      pin = observeConsumerStatus(original, status, options.policy, started, performance.now());
      schedule();
      notify();
      return current().kind === "allowed";
    } catch { seal(); return false; }
  }
  return {
    access,
    pin: () => pin,
    refresh() {
      if (inFlight !== undefined) { return inFlight; }
      const attempt = refreshOnce().finally(() => { if (inFlight === attempt) { inFlight = undefined; } });
      inFlight = attempt;
      return attempt;
    },
    close() { seal(); listeners.clear(); },
  };
}
