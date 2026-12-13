import type { NotesAccess } from "./notes-client.contracts.ts";
import type { NotesRecoveryClock } from "./notes-recovery.composition-contracts.ts";

interface Deadline {
  readonly deadline: number;
  readonly changed: () => void;
  timer: ReturnType<typeof setTimeout> | undefined;
}

/** Cooperative TEST Host access; this is not a production identity provider. */
export function createBrowserAccess(initialExpiry: number, sharedAccessAllowed: () => boolean = () => true) {
  let expiresAt = initialExpiry;
  let revoked = false;
  let closed = false;
  let clockOffset = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const now = () => Date.now() + clockOffset;
  const deadlines = new Set<Deadline>();
  const scheduleDeadline = (entry: Deadline) => {
    if (entry.timer !== undefined) { clearTimeout(entry.timer); entry.timer = undefined; }
    if (closed || !deadlines.has(entry)) { return; }
    const remaining = entry.deadline - now();
    if (remaining <= 0) { deadlines.delete(entry); entry.changed(); return; }
    entry.timer = setTimeout(() => { scheduleDeadline(entry); }, Math.min(remaining, 2_147_483_647));
  };
  const clock: NotesRecoveryClock = {
    now,
    scheduleAt(deadline, changed) {
      if (!Number.isSafeInteger(deadline) || deadline < 0 || closed) { throw new Error("Invalid recovery deadline"); }
      const entry: Deadline = { deadline, changed, timer: undefined };
      deadlines.add(entry);
      entry.timer = setTimeout(() => { scheduleDeadline(entry); }, Math.max(0, Math.min(deadline - now(), 2_147_483_647)));
      return () => { deadlines.delete(entry); if (entry.timer !== undefined) { clearTimeout(entry.timer); } };
    },
  };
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
      return !closed && !revoked && expiresAt > now() && sharedAccessAllowed()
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
    clock,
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
      // Notifications may schedule a replacement; advance only this snapshot.
      const currentDeadlines = [...deadlines];
      for (const entry of currentDeadlines) { scheduleDeadline(entry); }
    },
    close() {
      closed = true;
      schedule();
      notify();
      listeners.clear();
      for (const entry of deadlines) { if (entry.timer !== undefined) { clearTimeout(entry.timer); } }
      deadlines.clear();
    },
  };
}
