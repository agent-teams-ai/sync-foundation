import type { NotesAccess } from "./notes-client.contracts.ts";

/** Cooperative TEST Host access; this is not a production identity provider. */
export function createBrowserAccess(initialExpiry: number) {
  let expiresAt = initialExpiry;
  let revoked = false;
  let closed = false;
  let clockOffset = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const now = () => Date.now() + clockOffset;
  const notify = () => { for (const listener of listeners) { listener(); } };
  const schedule = () => {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    const remaining = expiresAt - now();
    if (!closed && !revoked && remaining > 0) {
      timer = setTimeout(() => { schedule(); notify(); }, Math.min(remaining, 2_147_483_647));
    }
  };
  const access: NotesAccess = {
    current() {
      return !closed && !revoked && expiresAt > now()
        ? { kind: "allowed", expiresAt }
        : { kind: "denied" };
    },
    subscribe(changed) {
      listeners.add(changed);
      return () => { listeners.delete(changed); };
    },
  };
  schedule();
  return {
    access,
    refresh(nextExpiry: number) {
      if (closed) { throw new Error("Access scope is closed"); }
      expiresAt = nextExpiry;
      revoked = false;
      schedule();
      notify();
    },
    revoke() {
      revoked = true;
      schedule();
      notify();
    },
    /** Only this time boundary is controlled by the expiry qualification. */
    advanceClock(milliseconds: number) {
      if (!Number.isSafeInteger(milliseconds) || milliseconds < 0 ||
          !Number.isSafeInteger(clockOffset + milliseconds)) { throw new Error("Invalid clock advance"); }
      clockOffset += milliseconds;
      schedule();
      notify();
    },
    close() {
      closed = true;
      schedule();
      notify();
      listeners.clear();
    },
  };
}
