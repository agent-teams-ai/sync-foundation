import { open, stat } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { settleUpload } from "@agent-teams/sync-foundation";
import { resolveOrSubmitOriginal } from "./notes-recovery.dispatch.ts";
import { NotesRecoveryFailure, recoveryContractFailure } from "./notes-recovery.failure.ts";
import { assertReceiptBinding, parseRecoveryJson } from "./notes-recovery.local.ts";
import { checkedNow } from "./notes-recovery.policy.ts";
import { parseNoteAuthorityRead, parseNoteOutcomeLookup, parseRecordedNoteRename, parseRetainedNoteOutcome, recoveryInstant } from "./notes-recovery.validation.ts";
import type { NoteAuthorityRead, NoteOutcomeLookup, NoteRetainedOutcome, NotesAuthorityRecovery, RecordedNoteRename } from "./notes-recovery.contracts.ts";
import type { NotesRecoveryBinding } from "./notes-recovery.composition-contracts.ts";
import type { Outcome } from "./notes-command.contracts.ts";

type AvailableOwner = Extract<NoteAuthorityRead, { readonly kind: "available" }>;
type BoundedOriginal = Extract<RecordedNoteRename, { readonly format: "bounded-v2" }>;
type NotSeen = Extract<NoteOutcomeLookup, { readonly kind: "not-seen" }>;

interface DirectBinding extends NotesRecoveryBinding {
  readonly noteId: string;
}
interface DirectScope {
  readonly binding: DirectBinding;
  readonly now: () => number;
  /** A fixed Host access/lease fence, independent of online connection. */
  readonly assertCurrent: () => void;
}
type StoreOrigin = { readonly kind: "fresh"; readonly owner: AvailableOwner } | { readonly kind: "existing" };
interface Draft {
  readonly title: string;
  readonly revision: number;
  readonly baseRevision: number;
}
interface Pending {
  readonly original: BoundedOriginal;
  readonly draftRevision: number;
  readonly receipt: NoteRetainedOutcome | null;
}

function boundOwner(value: unknown, binding: DirectBinding): AvailableOwner {
  const owner = parseNoteAuthorityRead(value);
  if (owner.kind !== "available" || owner.actorId !== binding.actorId || owner.targetId !== binding.targetId ||
      owner.admission.kind !== "open") { throw recoveryContractFailure(); }
  return owner;
}

function decodeDraft(row: Record<string, unknown>): Draft {
  const title = row.title;
  const revision = recoveryInstant(row.revision);
  const baseRevision = recoveryInstant(row.base_revision);
  if (typeof title !== "string" || title.length > 256 || revision < 1 || baseRevision < 1 ||
      baseRevision >= Number.MAX_SAFE_INTEGER) { throw recoveryContractFailure(); }
  return { title, revision, baseRevision };
}

function decodePending(row: Record<string, unknown>, binding: DirectBinding): Pending {
  const original = parseRecordedNoteRename(parseRecoveryJson(row.original));
  const draftRevision = recoveryInstant(row.draft_revision);
  if (original.format !== "bounded-v2" || original.command.noteId !== binding.noteId ||
      original.command.requestId !== row.request_id || draftRevision < 1) { throw recoveryContractFailure(); }
  const receipt = row.receipt === null ? null : parseRetainedNoteOutcome(parseRecoveryJson(row.receipt));
  if (receipt !== null) { assertReceiptBinding(receipt, original, binding); }
  return { original, draftRevision, receipt };
}

function initializeStore(db: DatabaseSync, scope: DirectScope, owner: AvailableOwner): void {
  const checked = boundOwner(owner, scope.binding);
  db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE scope (id INTEGER PRIMARY KEY CHECK (id = 1), format INTEGER NOT NULL,
      target_id TEXT NOT NULL, actor_id TEXT NOT NULL, note_id TEXT NOT NULL, owner TEXT NOT NULL,
      continuity_hold INTEGER NOT NULL CHECK (continuity_hold IN (0, 1))) STRICT;
    CREATE TABLE draft (id INTEGER PRIMARY KEY CHECK (id = 1), title TEXT NOT NULL,
      revision INTEGER NOT NULL, base_revision INTEGER NOT NULL) STRICT;
    CREATE TABLE commands (request_id TEXT PRIMARY KEY, draft_revision INTEGER NOT NULL UNIQUE,
      original TEXT NOT NULL, receipt TEXT, lookup TEXT, completed INTEGER NOT NULL DEFAULT 0
      CHECK (completed IN (0, 1)), CHECK (completed = 0 OR receipt IS NOT NULL)) STRICT;`);
  try {
    db.prepare("INSERT INTO scope VALUES (1, 1, ?, ?, ?, ?, 0)").run(
      scope.binding.targetId, scope.binding.actorId, scope.binding.noteId, JSON.stringify(checked));
    scope.assertCurrent();
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}

function loadOwner(db: DatabaseSync, binding: DirectBinding): AvailableOwner {
  const row = db.prepare("SELECT * FROM scope WHERE id = 1").get();
  if (row?.format !== 1 || row.target_id !== binding.targetId || row.actor_id !== binding.actorId ||
      row.note_id !== binding.noteId) { throw recoveryContractFailure(); }
  return boundOwner(parseRecoveryJson(row.owner), binding);
}

function checkedWindow(owner: AvailableOwner, now: number) {
  if (owner.admission.kind !== "open" || now < owner.checkedAt) { throw recoveryContractFailure(); }
  const window = owner.admission.window;
  if (now >= window.validUntil) {
    throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.command-validity-expired", validUntil: window.validUntil } });
  }
  return window;
}

function assertEligible(original: BoundedOriginal, previous: NotSeen, now: number): void {
  const { incarnation, validUntil } = original.command.recovery;
  if (previous.incarnation !== incarnation || previous.coverageThrough < validUntil) {
    throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.continuity-unconfirmed" } });
  }
  if (now >= validUntil || previous.checkedAt >= validUntil) {
    throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.command-validity-expired", validUntil } });
  }
}

/** Opt-in Node/SQLite reference: one fixed note and one pending original at a
 * time. Its Host owns the file and exclusive lifetime; there is no PowerSync
 * database, projection cache, automatic scheduler, or implicit authority rebind. */
export class DirectNotesCustody {
  private closed = false;
  private resuming = false;
  private readonly db: DatabaseSync;
  private readonly scope: DirectScope;
  private readonly owner: AvailableOwner;

  static async open(filename: string, input: DirectScope, origin: StoreOrigin): Promise<DirectNotesCustody> {
    const scope = { ...input, binding: Object.freeze({ ...input.binding }) };
    scope.assertCurrent();
    if (origin.kind === "fresh") {
      // No existing file can become a freshly initialized authority.
      const file = await open(filename, "wx", 0o600);
      await file.close();
    } else if (!(await stat(filename)).isFile()) { throw recoveryContractFailure(); }
    scope.assertCurrent();
    return new DirectNotesCustody(filename, scope, origin);
  }

  private constructor(filename: string, scope: DirectScope, origin: StoreOrigin) {
    this.scope = scope;
    this.db = new DatabaseSync(filename);
    try {
      if (origin.kind === "existing") { loadOwner(this.db, this.scope.binding); }
      this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;");
      if (origin.kind === "fresh") { initializeStore(this.db, this.scope, origin.owner); }
      this.owner = loadOwner(this.db, this.scope.binding);
      this.guard();
    } catch (error) { this.db.close(); throw error; }
  }

  private guard(): void {
    if (this.closed) { throw new NotesRecoveryFailure({ kind: "unavailable", reason: { code: "notes.scope-closed" } }); }
    this.scope.assertCurrent();
  }

  private write<Result>(action: () => Result): Result {
    this.guard();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = action();
      this.guard();
      this.db.exec("COMMIT");
      return result;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  readDraft(): Draft | null {
    this.guard();
    const row = this.db.prepare("SELECT * FROM draft WHERE id = 1").get();
    return row === undefined ? null : decodeDraft(row);
  }

  /** Feature supplies the reviewed base; custody only owns draft revision CAS. */
  saveDraft(title: string, baseRevision: number, expectedDraftRevision: number): Draft {
    return this.write(() => {
      const previous = this.readDraft();
      if ((previous?.revision ?? 0) !== expectedDraftRevision) { throw new Error("Stale direct draft"); }
      const draft = decodeDraft({ title, revision: expectedDraftRevision + 1, base_revision: baseRevision });
      this.db.prepare("INSERT OR REPLACE INTO draft VALUES (1, ?, ?, ?)").run(draft.title, draft.revision, draft.baseRevision);
      return draft;
    });
  }

  pending(): Pending | null {
    this.guard();
    const row = this.db.prepare("SELECT * FROM commands WHERE completed = 0 ORDER BY draft_revision LIMIT 1").get();
    return row === undefined ? null : decodePending(row, this.scope.binding);
  }

  admitDraft(draftRevision: number, requestId: string): BoundedOriginal {
    return this.write(() => {
      const retained = this.db.prepare("SELECT * FROM commands WHERE draft_revision = ?").get(draftRevision);
      if (retained !== undefined) { return decodePending(retained, this.scope.binding).original; }
      if (this.continuityHeld()) { throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.continuity-unconfirmed" } }); }
      if (this.pending() !== null) { throw new Error("Original direct command remains pending"); }
      const draft = this.readDraft();
      if (draft === null || draft.revision !== draftRevision) { throw new Error("Stale direct draft"); }
      const recovery = checkedWindow(this.owner, checkedNow(this.scope.now));
      const original = parseRecordedNoteRename({ format: "bounded-v2", command: {
        requestId, noteId: this.scope.binding.noteId, expectedRevision: draft.baseRevision, title: draft.title, recovery,
      } });
      if (original.format !== "bounded-v2") { throw recoveryContractFailure(); }
      this.db.prepare("INSERT INTO commands (request_id, draft_revision, original) VALUES (?, ?, ?)")
        .run(requestId, draftRevision, JSON.stringify(original));
      return original;
    });
  }

  receipt(requestId: string): NoteRetainedOutcome | null {
    this.guard();
    const row = this.db.prepare("SELECT * FROM commands WHERE request_id = ?").get(requestId);
    return row === undefined ? null : decodePending(row, this.scope.binding).receipt;
  }

  continuityHeld(): boolean {
    this.guard();
    const row = this.db.prepare("SELECT continuity_hold FROM scope WHERE id = 1").get();
    if (row?.continuity_hold !== 0 && row?.continuity_hold !== 1) { throw recoveryContractFailure(); }
    return row.continuity_hold === 1;
  }

  private recordLookup(original: BoundedOriginal, outcome: NoteOutcomeLookup): void {
    this.write(() => {
      const changed = this.db.prepare("UPDATE commands SET lookup = ? WHERE request_id = ? AND completed = 0 AND original = ?")
        .run(JSON.stringify(outcome), original.command.requestId, JSON.stringify(original));
      if (changed.changes !== 1) { throw recoveryContractFailure(); }
      if (outcome.kind === "continuity-unconfirmed" || outcome.kind === "expired") {
        this.db.exec("UPDATE scope SET continuity_hold = 1 WHERE id = 1");
      }
    });
  }

  private persistReceipt(original: BoundedOriginal, receipt: NoteRetainedOutcome): void {
    assertReceiptBinding(receipt, original, this.scope.binding);
    this.write(() => {
      const encoded = JSON.stringify(receipt);
      const changed = this.db.prepare("UPDATE commands SET receipt = ? WHERE request_id = ? AND original = ? AND completed = 0 AND (receipt IS NULL OR receipt = ?)")
        .run(encoded, original.command.requestId, JSON.stringify(original), encoded);
      if (changed.changes !== 1) { throw recoveryContractFailure(); }
    });
  }

  private complete(original: BoundedOriginal): void {
    this.write(() => {
      const changed = this.db.prepare("UPDATE commands SET completed = 1 WHERE request_id = ? AND original = ? AND completed = 0 AND receipt IS NOT NULL")
        .run(original.command.requestId, JSON.stringify(original));
      if (changed.changes !== 1) { throw recoveryContractFailure(); }
    });
  }

  /** Explicit one-pass resume, never an additional retry scheduler. */
  async resume(authority: NotesAuthorityRecovery, submit: (original: RecordedNoteRename) => Promise<Outcome>): Promise<void> {
    this.guard();
    if (this.resuming) { throw new Error("Direct original settlement is already running"); }
    const pending = this.pending();
    if (pending === null) { return; }
    this.resuming = true;
    const original = pending.original;
    const lookup = async () => parseNoteOutcomeLookup(await authority.resolveCommandOutcome(original));
    try {
      await settleUpload({ command: original, complete: async () => { this.complete(original); } }, {
        submit: () => resolveOrSubmitOriginal(original, {
          binding: this.scope.binding,
          assertCurrent: () => { this.guard(); },
          resolveBefore: async () => {
            if (pending.receipt !== null) { return { kind: "settled", receipt: pending.receipt }; }
            const outcome = await lookup();
            this.recordLookup(original, outcome);
            return outcome;
          },
          assertEligible: (previous) => {
            if (this.continuityHeld()) { throw new NotesRecoveryFailure({ kind: "held", reason: { code: "notes.continuity-unconfirmed" } }); }
            assertEligible(original, previous, checkedNow(this.scope.now));
          },
          submitOriginal: submit,
          resolveAfter: lookup,
          retainUnsettled: async (outcome) => { this.recordLookup(original, outcome); },
        }),
        persistReceipt: async (_, receipt) => { this.persistReceipt(original, receipt); },
      });
    } finally { this.resuming = false; }
  }

  close(): void {
    if (this.closed) { return; }
    if (this.resuming) { throw new Error("Await direct settlement before closing its owned store"); }
    this.db.close();
    this.closed = true;
  }
}
