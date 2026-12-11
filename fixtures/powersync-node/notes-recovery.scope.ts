import type { CommonPowerSyncDatabase } from "@powersync/common";
import { NotesRecoveryFailure, recoveryContractFailure } from "./notes-recovery.failure.ts";
import type { NoteRecoveryFailureOutcome } from "./notes-recovery.failure.ts";
import { checkedNow } from "./notes-recovery.policy.ts";
import { parseNoteAuthorityRead, recoveryInstant, recoveryString } from "./notes-recovery.validation.ts";
import type { NotesRecoveryPreparationOptions } from "./notes-recovery.composition-contracts.ts";
import type { NoteAuthorityRead, NoteRecoveryRestrictionReason, NotesScopeRecoveryView } from "./notes-recovery.contracts.ts";

interface ScopeRecord {
  readonly incarnation: string;
  readonly checkedAt: number;
  readonly validUntil: number;
  readonly held: boolean;
}

type ScopeRow = { target_id: unknown; actor_id: unknown; incarnation: unknown;
  checked_at: unknown; valid_until: unknown; continuity_hold: unknown };

/** One Notes-owned scope fact and its observation; it owns neither the DB nor uploads. */
export class NotesRecoveryContext {
  readonly database: CommonPowerSyncDatabase;
  readonly options: NotesRecoveryPreparationOptions;
  private record: ScopeRecord | null = null;
  private fault: NoteRecoveryRestrictionReason | null = null;
  private failure: NoteRecoveryFailureOutcome | null = null;
  private scopeGeneration = 0;
  private holdPersistenceRevision = 0;
  private persistedHoldRevision = 0;
  private verified = false;
  private closed = false;
  private closing: Promise<void> | undefined;
  private wake: (() => void) | undefined;
  private stopAccess: (() => void) | undefined;
  private stopDatabase: (() => void) | undefined;
  private pendingDeadline: number | null = null;
  private queueSerial = 0;
  private readonly listeners = new Set<() => void>();
  private readonly pending = new Set<Promise<unknown>>();

  constructor(database: CommonPowerSyncDatabase, options: NotesRecoveryPreparationOptions) {
    this.database = database;
    this.options = { ...options, binding: { targetId: recoveryString(options.binding.targetId),
      actorId: recoveryString(options.binding.actorId) } };
  }

  assertAccess(): void {
    if (this.closed) { throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.scope-closed" } }); }
    if (this.options.access.current().kind !== "allowed") {
      throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.access-expired" } });
    }
  }

  assertStorage(): void {
    this.assertAccess();
    if (this.fault !== null) {
      throw new NotesRecoveryFailure(this.failure ?? { kind: "unavailable", reason: { code: "notes.recovery-storage-unavailable" } });
    }
  }

  async run<Result>(action: () => Promise<Result>): Promise<Result> {
    this.assertAccess();
    const pending = Promise.resolve().then(() => { this.assertAccess(); return action(); });
    this.pending.add(pending);
    try { return await pending; } finally { this.pending.delete(pending); }
  }

  private parseRow(row: ScopeRow): ScopeRecord {
    const binding = this.options.binding;
    if (row.target_id !== binding.targetId || row.actor_id !== binding.actorId ||
        (row.continuity_hold !== 0 && row.continuity_hold !== 1)) { throw recoveryContractFailure(); }
    const checkedAt = recoveryInstant(row.checked_at);
    const validUntil = recoveryInstant(row.valid_until);
    if (validUntil <= checkedAt) { throw recoveryContractFailure(); }
    return { incarnation: recoveryString(row.incarnation), checkedAt, validUntil, held: row.continuity_hold === 1 };
  }

  async hydrate(): Promise<void> {
    try {
      const origin = this.options.storeOrigin;
      const firstOpen = origin?.kind === "created-for-this-open"
        ? origin.beginEstablishment(this.database, this.options.binding) : null;
      const row = await this.database.getOptional<ScopeRow>("SELECT * FROM notes_recovery_scope WHERE id = 'scope'");
      if (firstOpen !== null) {
        if (row !== null || this.options.recoveryOnly === true) { throw recoveryContractFailure(); }
        await this.establish(firstOpen);
      } else { this.record = row === null ? null : this.parseRow(row); }
      if (this.options.recoveryOnly === true && this.record !== null) { await this.holdContinuity(); }
    } catch (error) {
      this.failure = error instanceof NotesRecoveryFailure ? error.outcome
        : { kind: "unavailable", reason: { code: "notes.recovery-storage-unavailable" } };
      this.fault = this.failure.reason;
    }
    this.stopAccess = this.options.access.subscribe(() => { this.notify(); });
    this.stopDatabase = this.database.database.registerListener({ tablesUpdated: () => { void this.observeQueueDeadline(); } });
    await this.observeQueueDeadline();
    this.schedule();
    this.notify();
  }

  private async establish(assertFirstOpen: () => void): Promise<void> {
    this.assertAccess();
    assertFirstOpen();
    const value = parseNoteAuthorityRead(await this.options.authority.inspectAuthority());
    this.assertAccess();
    assertFirstOpen();
    if (value.kind !== "available") { throw new NotesRecoveryFailure(value); }
    if (value.admission.kind !== "open") {
      throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.continuity-unconfirmed" } });
    }
    this.assertAuthorityBinding(value);
    const next: ScopeRecord = { incarnation: value.incarnation, checkedAt: value.checkedAt,
      validUntil: value.admission.window.validUntil, held: false };
    await this.database.writeTransaction(async (tx) => {
      this.assertAccess();
      assertFirstOpen();
      await tx.execute("INSERT INTO notes_recovery_scope (id, target_id, actor_id, incarnation, checked_at, valid_until, continuity_hold) VALUES ('scope', ?, ?, ?, ?, ?, 0)",
        [this.options.binding.targetId, this.options.binding.actorId, next.incarnation, next.checkedAt, next.validUntil]);
      this.assertAccess();
      assertFirstOpen();
    });
    this.record = next;
    this.verified = true;
  }

  private assertAuthorityBinding(value: Extract<NoteAuthorityRead, { kind: "available" }>): void {
    if (value.actorId !== this.options.binding.actorId || value.targetId !== this.options.binding.targetId) {
      throw recoveryContractFailure();
    }
  }

  private restriction(evaluatedAt: number): NoteRecoveryRestrictionReason | null {
    if (this.closed) { return { code: "notes.scope-closed" }; }
    if (this.options.access.current().kind !== "allowed") { return { code: "notes.access-expired" }; }
    if (this.fault !== null) { return this.fault; }
    if (this.options.recoveryOnly === true || this.record === null || this.record.held) { return { code: "notes.continuity-unconfirmed" }; }
    if (evaluatedAt >= this.record.validUntil) {
      return { code: "notes.command-validity-expired", validUntil: this.record.validUntil };
    }
    return null;
  }

  current(): NotesScopeRecoveryView {
    const evaluatedAt = checkedNow(this.options.clock.now);
    const reason = this.restriction(evaluatedAt);
    const record = this.record;
    const qualified = this.options.recoveryOnly !== true && record !== null && !record.held && this.fault === null;
    const authority: NotesScopeRecoveryView["authority"] = qualified
      ? { kind: this.verified ? "verified-current" : "last-known", incarnation: record.incarnation, checkedAt: record.checkedAt }
      : { kind: "unconfirmed" };
    return {
      evaluatedAt, authority, projectionContinuity: qualified ? "last-qualified-incarnation" : "unconfirmed",
      admission: reason !== null || record === null ? { kind: "held", reason: reason ?? { code: "notes.continuity-unconfirmed" } }
        : { kind: "open", basis: this.verified ? "verified-current" : "last-known",
          window: { incarnation: record.incarnation, validUntil: record.validUntil } },
    };
  }

  subscribe(changed: () => void): () => void {
    if (this.closed) { return () => {}; }
    this.listeners.add(changed);
    changed();
    return () => { this.listeners.delete(changed); };
  }

  private notify(): void { if (!this.closed) { for (const changed of this.listeners) { changed(); } } }

  private schedule(): void {
    this.wake?.();
    this.wake = undefined;
    if (this.closed || this.record === null || this.record.held) { return; }
    const now = checkedNow(this.options.clock.now);
    const deadlines = [this.record.validUntil, this.pendingDeadline].filter((value): value is number => value !== null && value > now);
    if (deadlines.length > 0) {
      this.wake = this.options.clock.scheduleAt(Math.min(...deadlines), () => {
        this.verified = false;
        void this.observeQueueDeadline();
        this.notify();
      });
    }
  }

  private async observeQueueDeadline(): Promise<void> {
    if (this.closed) { return; }
    const serial = ++this.queueSerial;
    const work = (async () => {
      try {
        const batch = await this.database.getCrudBatch(8);
        if (this.closed || serial !== this.queueSerial) { return; }
        const now = checkedNow(this.options.clock.now);
        let deadline: number | null = null;
        for (const entry of batch?.crud ?? []) {
          const value: unknown = entry.opData?.valid_until;
          if (entry.table === "command_intents" && entry.opData?.schema_version === 2 &&
              typeof value === "number" && Number.isSafeInteger(value) && value > now) {
            deadline = deadline === null ? value : Math.min(deadline, value);
          }
        }
        this.pendingDeadline = deadline;
        this.schedule();
      } catch {
        if (!this.closed && serial === this.queueSerial) {
          this.fault = { code: "notes.recovery-storage-unavailable" };
          this.notify();
        }
      }
    })();
    this.pending.add(work);
    try { await work; } finally { this.pending.delete(work); }
  }

  async holdContinuity(): Promise<void> {
    this.assertAccess();
    this.scopeGeneration++;
    this.verified = false;
    if (this.record !== null) {
      this.holdPersistenceRevision++;
      this.record = { ...this.record, held: true };
    }
    this.schedule();
    this.notify();
    await this.persistContinuityHold();
  }

  private async persistContinuityHold(): Promise<void> {
    const revision = this.holdPersistenceRevision;
    if (revision <= this.persistedHoldRevision) { return; }
    try {
      await this.database.writeTransaction(async (tx) => {
        await tx.execute("UPDATE notes_recovery_scope SET continuity_hold = 1 WHERE id = 'scope' AND target_id = ? AND actor_id = ?",
          [this.options.binding.targetId, this.options.binding.actorId]);
        const row = await tx.getOptional<ScopeRow>("SELECT * FROM notes_recovery_scope WHERE id = 'scope'");
        if (row !== null && !this.parseRow(row).held) { throw recoveryContractFailure(); }
      });
      // An older successful write covers only the revision it captured before
      // waiting; it cannot discharge a newer hold's failed persistence attempt.
      this.persistedHoldRevision = Math.max(this.persistedHoldRevision, revision);
    } catch (error) {
      this.failure = error instanceof NotesRecoveryFailure ? error.outcome
        : { kind: "unavailable", reason: { code: "notes.recovery-storage-unavailable" } };
      this.fault = this.failure.reason;
      this.notify();
      throw error;
    }
  }

  async refresh(): Promise<NoteAuthorityRead> {
    return this.run(async () => {
      const generation = ++this.scopeGeneration;
      const value = parseNoteAuthorityRead(await this.options.authority.inspectAuthority());
      this.assertAccess();
      this.verified = false;
      if (value.kind === "available") {
        this.assertAuthorityBinding(value);
        await this.observeAuthority(value, generation);
      }
      this.schedule();
      this.notify();
      return value;
    });
  }

  private async observeAuthority(value: Extract<NoteAuthorityRead, { kind: "available" }>, generation: number): Promise<void> {
    const previous = this.record;
    if (this.options.recoveryOnly === true || previous === null || this.fault !== null) { return; }
    if (value.admission.kind === "closed" || value.incarnation !== previous.incarnation) {
      await this.holdContinuity();
      return;
    }
    if (previous.held || generation !== this.scopeGeneration) { return; }
    const validUntil = value.admission.window.validUntil;
    let updated: ScopeRecord | null;
    try {
      updated = await this.database.writeTransaction(async (tx) => {
        this.assertAccess();
        if (generation !== this.scopeGeneration || this.record?.held !== false) { return null; }
        const row = await tx.getOptional<ScopeRow>("SELECT * FROM notes_recovery_scope WHERE id = 'scope'");
        if (row === null) { this.record = null; return null; }
        const stored = this.parseRow(row);
        if (stored.held) { this.record = stored; return null; }
        if (stored.incarnation !== previous.incarnation) { throw recoveryContractFailure(); }
        await tx.execute("UPDATE notes_recovery_scope SET checked_at = ?, valid_until = ? WHERE id = 'scope' AND target_id = ? AND actor_id = ? AND incarnation = ? AND continuity_hold = 0",
          [value.checkedAt, validUntil, this.options.binding.targetId, this.options.binding.actorId, previous.incarnation]);
        // Public PowerSync views may report rowsAffected=0 after a real trigger write.
        // Verify the owner row inside this same native transaction instead.
        const after = await tx.getOptional<ScopeRow>("SELECT * FROM notes_recovery_scope WHERE id = 'scope'");
        if (after === null) { this.record = null; return null; }
        const saved = this.parseRow(after);
        if (saved.held || saved.incarnation !== previous.incarnation || saved.checkedAt !== value.checkedAt || saved.validUntil !== validUntil) {
          throw recoveryContractFailure();
        }
        return saved;
      });
    } catch (error) { this.fault = { code: "notes.recovery-storage-unavailable" }; throw error; }
    if (updated === null || generation !== this.scopeGeneration || this.record?.held !== false || this.closed) { return; }
    this.record = updated;
    this.verified = true;
  }

  private stopOwnedObservers(): unknown[] {
    const failures: unknown[] = [];
    for (const field of ["wake", "stopAccess", "stopDatabase"] as const) {
      const stop = this[field];
      if (stop !== undefined) {
        try { stop(); this[field] = undefined; }
        catch (error) { failures.push(error); }
      }
    }
    this.listeners.clear();
    return failures;
  }

  private async finishClose(): Promise<void> {
    const failures = this.stopOwnedObservers();
    await Promise.allSettled(this.pending);
    // This teardown write needs no live access lease; it only preserves the
    // already learned hold and never sends a command or releases borrowed storage.
    try { await this.persistContinuityHold(); }
    catch (error) { failures.push(error); }
    if (failures.length > 0) {
      throw new AggregateError(failures, "Notes recovery cleanup or hold persistence failed after owned work settled");
    }
  }

  close(): Promise<void> {
    if (this.closing !== undefined) { return this.closing; }
    this.closed = true;
    // Install the attempt before cleanup can reenter close. Failed attempts
    // remain sealed and are retried only by an explicit subsequent close call.
    const closing: Promise<void> = Promise.resolve().then(() => this.finishClose()).catch((error: unknown) => {
      if (this.closing === closing) { this.closing = undefined; }
      throw error;
    });
    this.closing = closing;
    return closing;
  }
}
