import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { ResolvedTable, Schema } from "@powersync/common";
import type { CommonPowerSyncDatabase } from "@powersync/common";
import { createPowerSyncUploader } from "@agent-teams/sync-foundation/powersync";
import { uploadOptions } from "./notes.ts";
import { openClient, uploadOne } from "./client.ts";
import { createNotesClient } from "./notes-client.ts";
import type { DraftAdmission, NoteRead, NotesAccess } from "./notes-client.contracts.ts";
import type { Outcome, RenameIntent } from "./notes.ts";

const allowed: NotesAccess = {
  current: () => ({ kind: "allowed", expiresAt: Date.now() + 60_000 }),
  subscribe: () => () => {},
};

/** Native client setup only; real projection delivery is qualified by service/browser E2E. */
async function projection(database: CommonPowerSyncDatabase, id: string, title: string, revision: number) {
  await database.execute("INSERT OR REPLACE INTO notes (id, title, revision) VALUES (?, ?, ?)", [id, title, revision]);
  const setup = await database.getNextCrudTransaction();
  assert.ok(setup !== null && setup.crud.every((entry) => entry.table === "notes"));
  await setup.complete();
}

function admitted(result: DraftAdmission) {
  assert.equal(result.kind, "admitted");
  return result;
}

function available(result: NoteRead) {
  assert.equal(result.kind, "available");
  return result.value;
}

async function receiptLookupPlans(database: CommonPowerSyncDatabase, noteId: string) {
  // Explain the same predicates and ordering used for retained identity and
  // latest receipt reads. Public views must use the declared compound indexes.
  const identity = await database.getAll<{ detail: string }>(
    "EXPLAIN QUERY PLAN SELECT id FROM receipts WHERE note_id = ? AND draft_revision = ? AND resolution_of IS ? AND (? IS NULL OR expected_revision = ?)",
    [noteId, 1, null, null, null]);
  const latest = await database.getAll<{ detail: string }>(
    "EXPLAIN QUERY PLAN SELECT id, draft_revision, submitted_title, expected_revision, accepted_revision, status FROM receipts WHERE note_id = ? AND draft_revision IS NOT NULL ORDER BY admission_order DESC LIMIT 1",
    [noteId]);
  return { identity: identity.map((row) => row.detail).join("\n"), latest: latest.map((row) => row.detail).join("\n") };
}

await test("headless authoring preserves a newer draft and one original admission through lost responses and reopen", { timeout: 30_000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "notes-authoring-"));
  const filename = join(root, "client.sqlite");
  const owner = new DatabaseSync(join(root, "owner.sqlite"));
  owner.exec("CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL); CREATE TABLE receipts (id TEXT PRIMARY KEY, status TEXT NOT NULL);");
  const id = randomUUID();
  owner.prepare("INSERT INTO notes VALUES (?, 'original', 1)").run(id);
  let database = await openClient(filename);
  let notes = createNotesClient(database, allowed);
  try {
    // Reproduce an already installed schema before receipt indexes existed,
    // using only the public schema API. Reopen must add indexes without losing
    // its committed draft, retained identity or native pending bytes.
    await database.updateSchema(new Schema(database.schema.tables.map((table) =>
      new ResolvedTable({ ...table.options, indexes: [] }))));
    const beforeIndexes = await receiptLookupPlans(database, id);
    assert.doesNotMatch(beforeIndexes.identity, /USING INDEX .*note_draft_revision/);
    await projection(database, id, "original", 1);
    assert.deepEqual(await notes.saveDraft({ noteId: id, title: "first offline", expectedDraftRevision: 0 }), { kind: "saved", revision: 1 });
    // Deliberately lose the local response after the native transaction commits.
    await notes.submitDraft({ noteId: id, draftRevision: 1 });
    const queued = await database.getNextCrudTransaction();
    assert.ok(queued !== null && queued.crud[0] !== undefined);
    const originalIdentity = queued.crud[0].id;
    assert.deepEqual(await notes.saveDraft({ noteId: id, title: "newer retained text", expectedDraftRevision: 1 }), { kind: "saved", revision: 2 });
    assert.deepEqual(await notes.saveDraft({ noteId: id, title: "late old autosave", expectedDraftRevision: 1 }),
      { kind: "refused", reason: { code: "notes.stale-draft", currentRevision: 2 } });
    assert.deepEqual((await database.getNextCrudTransaction())?.crud, queued.crud);
    await notes.close();
    await database.close();
    database = await openClient(filename);
    notes = createNotesClient(database, allowed);
    const indexed = await receiptLookupPlans(database, id);
    assert.match(indexed.identity, /SEARCH .* USING INDEX .*note_draft_revision/);
    assert.match(indexed.latest, /SEARCH .* USING INDEX .*note_admission_order/);
    assert.doesNotMatch(indexed.latest, /USE TEMP B-TREE/);
    t.diagnostic("Retained receipt identity: " + indexed.identity);
    t.diagnostic("Latest receipt: " + indexed.latest);
    assert.deepEqual(await notes.submitDraft({ noteId: id, draftRevision: 1 }),
      { kind: "admitted", requestId: originalIdentity, repeated: true });
    let loseAcknowledgement = true;
    const submit = async (command: RenameIntent): Promise<Outcome> => {
      assert.equal(command.requestId, originalIdentity);
      assert.equal(command.title, "first offline");
      owner.exec("BEGIN");
      let status: Outcome;
      try {
        const receipt = owner.prepare("SELECT status FROM receipts WHERE id = ?").get(command.requestId);
        if (receipt === undefined) {
          const changed = owner.prepare("UPDATE notes SET title = ?, revision = revision + 1 WHERE id = ? AND revision = ?")
            .run(command.title, command.noteId, command.expectedRevision);
          status = changed.changes === 1 ? "committed" : "conflict";
          owner.prepare("INSERT INTO receipts VALUES (?, ?)").run(command.requestId, status);
        } else {
          assert.ok(receipt.status === "committed" || receipt.status === "conflict");
          status = receipt.status;
        }
        owner.exec("COMMIT");
      } catch (error) { owner.exec("ROLLBACK"); throw error; }
      if (loseAcknowledgement) { loseAcknowledgement = false; throw new Error("lost owner acknowledgement"); }
      return status;
    };
    await assert.rejects(uploadOne(database, submit), /lost owner acknowledgement/);
    assert.equal(available(await notes.read(id)).submission?.state, "pending-or-unknown");
    const receiptVisible = Promise.withResolvers<NoteRead>();
    const nextDraftEnabled = Promise.withResolvers<NoteRead>();
    const allowCompletion = Promise.withResolvers<void>();
    const observation = notes.watch(id, (value) => {
      if (value.kind === "available" && value.value.submission?.state === "committed") {
        if (value.value.reason?.code === "notes.pending-command") { receiptVisible.resolve(value); }
        if (value.value.actions.includes("submit")) { nextDraftEnabled.resolve(value); }
      }
    });
    const options = uploadOptions(submit);
    const uploading = createPowerSyncUploader({
      ...options,
      async persistReceipt(store, command, status) {
        await options.persistReceipt(store, command, status);
        // Hold the native transaction pending until its earlier receipt event
        // has actually been observed. Completion must produce a fresh view.
        await allowCompletion.promise;
      },
    })(database);
    try {
      assert.equal(database.currentStatus.connected, false);
      assert.equal(available(await receiptVisible.promise).actions.includes("submit"), false);
      allowCompletion.resolve();
      await uploading;
      assert.equal(available(await nextDraftEnabled.promise).draft?.title, "newer retained text");
    } finally {
      allowCompletion.resolve();
      await observation.close();
    }
    assert.equal(await database.getNextCrudTransaction(), null);
    const accepted = available(await notes.read(id));
    assert.ok(accepted.submission !== null && accepted.draft !== null);
    assert.equal(accepted.submission.state, "committed");
    assert.equal(accepted.submission.observation, "not-observed");
    assert.equal(accepted.draft.title, "newer retained text");
    assert.equal(accepted.draft.baseRevision, 1, "a draft saved before settlement keeps its original base");
    assert.deepEqual(await database.getAll("SELECT accepted_revision, draft_revision FROM receipts"),
      [{ accepted_revision: 2, draft_revision: 1 }]);
    await projection(database, id, "first offline", 2);
    assert.equal(available(await notes.read(id)).submission?.observation, "observed");
    await notes.close();
    await database.close();
    database = await openClient(filename);
    notes = createNotesClient(database, allowed);
    assert.equal(available(await notes.read(id)).draft?.title, "newer retained text");
    assert.equal(available(await notes.read(id)).draft?.baseRevision, 1);
    assert.deepEqual(await notes.submitDraft({ noteId: id, draftRevision: 1 }),
      { kind: "admitted", requestId: originalIdentity, repeated: true });
    assert.deepEqual({ ...owner.prepare("SELECT title, revision FROM notes WHERE id = ?").get(id) },
      { title: "first offline", revision: 2 });
    assert.equal(owner.prepare("SELECT COUNT(*) AS count FROM receipts").get()?.count, 1);
  } finally {
    await notes.close(); await database.close(); owner.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("a fresh edit after observing its own accepted draft uses that base but never adopts a foreign revision silently", async () => {
  const root = await mkdtemp(join(tmpdir(), "notes-sequential-"));
  const database = await openClient(join(root, "client.sqlite"));
  const notes = createNotesClient(database, allowed);
  const id = randomUUID();
  try {
    await projection(database, id, "original", 1);
    await notes.saveDraft({ noteId: id, title: "first accepted value", expectedDraftRevision: 0 });
    admitted(await notes.submitDraft({ noteId: id, draftRevision: 1 }));
    await uploadOne(database, async (command) => { assert.equal(command.expectedRevision, 1); return "committed"; });
    await projection(database, id, "first accepted value", 2);
    assert.deepEqual(await notes.saveDraft({ noteId: id, title: "next intentional edit", expectedDraftRevision: 1 }), { kind: "saved", revision: 2 });
    assert.equal(available(await notes.read(id)).draft?.baseRevision, 2);
    admitted(await notes.submitDraft({ noteId: id, draftRevision: 2 }));
    await uploadOne(database, async (command) => { assert.equal(command.expectedRevision, 2); return "committed"; });
    await projection(database, id, "next intentional edit", 3);
    assert.equal(available(await notes.read(id)).submission?.observation, "observed");
    await projection(database, id, "a later foreign change", 4);
    await notes.saveDraft({ noteId: id, title: "retain my next text", expectedDraftRevision: 2 });
    assert.equal(available(await notes.read(id)).draft?.baseRevision, 2);
    admitted(await notes.submitDraft({ noteId: id, draftRevision: 3 }));
    await uploadOne(database, async (command) => { assert.equal(command.expectedRevision, 2); return "conflict"; });
    assert.equal(available(await notes.read(id)).draft?.title, "retain my next text");
    assert.equal(available(await notes.read(id)).submission?.state, "conflict");
  } finally { await notes.close(); await database.close(); await rm(root, { recursive: true, force: true }); }
});

await test("explicit conflict resolution is idempotent and keeps the original receipt and newer input", async () => {
  const root = await mkdtemp(join(tmpdir(), "notes-conflict-"));
  const database = await openClient(join(root, "client.sqlite"));
  const notes = createNotesClient(database, allowed);
  const id = randomUUID();
  try {
    await projection(database, id, "original", 1);
    await notes.saveDraft({ noteId: id, title: "my retained choice", expectedDraftRevision: 0 });
    const original = admitted(await notes.submitDraft({ noteId: id, draftRevision: 1 }));
    await uploadOne(database, async () => "conflict");
    await projection(database, id, "other person's value", 2);
    assert.deepEqual(await notes.resolveConflict({ noteId: id, requestId: original.requestId, draftRevision: 1, observedRevision: 1 }),
      { kind: "refused", reason: { code: "notes.conflict-changed" } });
    const input = { noteId: id, requestId: original.requestId, draftRevision: 1, observedRevision: 2 };
    const resolution = admitted(await notes.resolveConflict(input));
    assert.notEqual(resolution.requestId, original.requestId);
    assert.deepEqual(await notes.resolveConflict(input), { ...resolution, repeated: true });
    await notes.saveDraft({ noteId: id, title: "later draft while resolving", expectedDraftRevision: 1 });
    await uploadOne(database, async (command) => {
      assert.equal(command.requestId, resolution.requestId);
      assert.equal(command.expectedRevision, 2);
      assert.equal(command.title, "my retained choice");
      return "committed";
    });
    await projection(database, id, "my retained choice", 3);
    assert.deepEqual(await notes.resolveConflict(input), { ...resolution, repeated: true });
    assert.deepEqual(await notes.submitDraft({ noteId: id, draftRevision: 1 }), { ...original, repeated: true });
    assert.equal(available(await notes.read(id)).draft?.title, "later draft while resolving");
    assert.deepEqual(await database.getAll("SELECT status FROM receipts ORDER BY admission_order"),
      [{ status: "conflict" }, { status: "committed" }]);
  } finally { await notes.close(); await database.close(); await rm(root, { recursive: true, force: true }); }
});

await test("open facade reports real SQLite write failure and rolls back admission without losing committed input", async () => {
  const root = await mkdtemp(join(tmpdir(), "notes-storage-"));
  const database = await openClient(join(root, "client.sqlite"));
  const notes = createNotesClient(database, allowed);
  const id = randomUUID();
  try {
    await projection(database, id, "original", 1);
    await notes.saveDraft({ noteId: id, title: "durable before failure", expectedDraftRevision: 0 });
    await database.execute("PRAGMA query_only = ON");
    assert.deepEqual(await notes.saveDraft({ noteId: id, title: "not saved", expectedDraftRevision: 1 }),
      { kind: "refused", reason: { code: "notes.storage-unavailable" } });
    assert.equal(available(await notes.read(id)).draft?.title, "durable before failure");
    await database.execute("PRAGMA query_only = OFF");
    await database.execute("CREATE TEMP TRIGGER reject_note_admission INSTEAD OF INSERT ON command_intents BEGIN SELECT RAISE(ABORT, 'fixture admission fault'); END");
    assert.deepEqual(await notes.submitDraft({ noteId: id, draftRevision: 1 }),
      { kind: "refused", reason: { code: "notes.storage-unavailable" } });
    assert.deepEqual(await database.getAll("SELECT id FROM receipts"), []);
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.equal(available(await notes.read(id)).draft?.title, "durable before failure");
    await database.execute("DROP TRIGGER reject_note_admission");
    assert.equal(admitted(await notes.submitDraft({ noteId: id, draftRevision: 1 })).repeated, false);
  } finally { await notes.close(); await database.close(); await rm(root, { recursive: true, force: true }); }
});

await test("bounded draft and native queue capacity preserve current text and reject stale concurrent admission", async () => {
  const root = await mkdtemp(join(tmpdir(), "notes-capacity-"));
  const database = await openClient(join(root, "client.sqlite"));
  const notes = createNotesClient(database, allowed);
  const ids = Array.from({ length: 9 }, () => randomUUID());
  try {
    for (const id of ids) { await projection(database, id, "original", 1); }
    for (const id of ids.slice(0, 8)) {
      assert.deepEqual(await notes.saveDraft({ noteId: id, title: "saved", expectedDraftRevision: 0 }), { kind: "saved", revision: 1 });
    }
    const first = ids[0]; const excess = ids[8];
    assert.ok(first !== undefined && excess !== undefined);
    const races = await Promise.all([notes.submitDraft({ noteId: first, draftRevision: 1 }), notes.submitDraft({ noteId: first, draftRevision: 1 })]);
    assert.equal(races.filter((result) => result.kind === "admitted").length, 1);
    assert.deepEqual(races.find((result) => result.kind === "refused"), { kind: "refused", reason: { code: "notes.admission-busy" } });
    for (const id of ids.slice(1, 8)) { admitted(await notes.submitDraft({ noteId: id, draftRevision: 1 })); }
    assert.equal((await database.getUploadQueueStats()).count, 8);
    assert.deepEqual(await notes.saveDraft({ noteId: excess, title: "outside bound", expectedDraftRevision: 0 }),
      { kind: "refused", reason: { code: "notes.draft-capacity" } });
    assert.deepEqual(await notes.saveDraft({ noteId: first, title: "new text at capacity", expectedDraftRevision: 1 }), { kind: "saved", revision: 2 });
    assert.deepEqual(await notes.submitDraft({ noteId: first, draftRevision: 2 }),
      { kind: "refused", reason: { code: "notes.queue-capacity" } });
    assert.equal(available(await notes.read(first)).draft?.title, "new text at capacity");
  } finally { await notes.close(); await database.close(); await rm(root, { recursive: true, force: true }); }
});

await test("supported saved formats reopen; unsupported work stays readable and expiry fences native observation and export", { timeout: 30_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "notes-evolution-"));
  const filename = join(root, "client.sqlite");
  let database = await openClient(filename, 1);
  let notes = createNotesClient(database, allowed, { version: 1 });
  const id = randomUUID();
  try {
    await projection(database, id, "original", 1);
    await notes.saveDraft({ noteId: id, title: "version one text", expectedDraftRevision: 0 });
    await notes.close(); await database.close();
    database = await openClient(filename, 2);
    let active = true;
    const listeners = new Set<() => void>();
    const access: NotesAccess = {
      current: () => active ? { kind: "allowed", expiresAt: Date.now() + 60_000 } : { kind: "denied" },
      subscribe: (changed) => { listeners.add(changed); return () => { listeners.delete(changed); }; },
    };
    notes = createNotesClient(database, access, { version: 2 });
    assert.equal(available(await notes.read(id)).draft?.annotation, null);
    assert.deepEqual(await notes.saveDraft({ noteId: id, title: "version two text", expectedDraftRevision: 1 }), { kind: "saved", revision: 2 });
    const first = Promise.withResolvers<NoteRead>();
    const sameRowChanged = Promise.withResolvers<NoteRead>();
    const expired = Promise.withResolvers<NoteRead>();
    let calls = 0;
    const subscription = notes.watch(id, (value) => {
      calls += 1;
      if (value.kind === "available") {
        first.resolve(value);
        if (value.value.draft?.annotation === "observed without changing row ID") { sameRowChanged.resolve(value); }
      } else { expired.resolve(value); }
    });
    await first.promise;
    await database.execute("UPDATE note_drafts SET annotation = ? WHERE id = ?", ["observed without changing row ID", id]);
    assert.equal(available(await sameRowChanged.promise).draft?.annotation, "observed without changing row ID");
    await database.execute("UPDATE note_drafts SET format_version = 3 WHERE id = ?", [id]);
    const futureId = randomUUID();
    await database.execute("INSERT INTO command_intents (id, schema_version, note_id, expected_revision, title) VALUES (?, 99, ?, 1, ?)",
      [futureId, id, "future queued text"]);
    const preserved = (await database.getNextCrudTransaction())?.crud;
    assert.equal(available(await notes.read(id)).reason?.code, "notes.unsupported-version");
    assert.deepEqual(await notes.saveDraft({ noteId: id, title: "must not replace", expectedDraftRevision: 2 }),
      { kind: "refused", reason: { code: "notes.unsupported-version" } });
    const exported = await notes.exportDraft(id);
    assert.equal(exported.kind, "exported");
    assert.match(exported.text, /version two text/);
    assert.match(exported.text, /"complete": false/);
    active = false;
    for (const changed of listeners) { changed(); }
    assert.deepEqual(await expired.promise, { kind: "unavailable", reason: { code: "notes.access-expired" } });
    assert.deepEqual(await notes.exportDraft(id), { kind: "refused", reason: { code: "notes.access-expired" } });
    await subscription.close();
    await notes.close();
    const sealedCalls = calls;
    active = true;
    for (const changed of listeners) { changed(); }
    assert.equal(calls, sealedCalls);
    assert.deepEqual(await notes.read(id), { kind: "unavailable", reason: { code: "notes.scope-closed" } });
    assert.deepEqual((await database.getNextCrudTransaction())?.crud, preserved);
    assert.equal((await database.getAll("SELECT title FROM note_drafts")).length, 1, "borrowed database survived facade close");
  } finally { await notes.close(); await database.close(); await rm(root, { recursive: true, force: true }); }
});

await test("watch rechecks the Host lease at dispatch and cleanup failure still fences local calls", { timeout: 30_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "notes-dispatch-lease-"));
  const database = await openClient(join(root, "client.sqlite"));
  const id = randomUUID();
  let active = true;
  let checks = 0;
  const access: NotesAccess = {
    current: () => {
      checks += 1;
      // The Host clock may cross its lease boundary after read's last check,
      // before the already queued observer continuation runs.
      if (checks === 2) { queueMicrotask(() => { active = false; }); }
      return active ? { kind: "allowed", expiresAt: Date.now() + 60_000 } : { kind: "denied" };
    },
    subscribe: () => () => { throw new Error("TEST access listener cleanup failed"); },
  };
  const notes = createNotesClient(database, access);
  try {
    await projection(database, id, "authorized content", 1);
    const first = Promise.withResolvers<NoteRead>();
    let published = 0;
    notes.watch(id, (value) => { published += 1; first.resolve(value); });
    assert.deepEqual(await first.promise, { kind: "unavailable", reason: { code: "notes.access-expired" } });
    active = true;
    const saving = notes.saveDraft({ noteId: id, title: "in-flight text", expectedDraftRevision: 0 });
    const closing = notes.close();
    assert.equal(notes.close(), closing, "repeat close shares the same settlement fence");
    await assert.rejects(closing, /cleanup failed after tracked work settled/);
    assert.deepEqual(await saving, { kind: "refused", reason: { code: "notes.scope-closed" } });
    const sealedCount = published;
    await database.execute("UPDATE notes SET title = ? WHERE id = ?", ["after close", id]);
    assert.equal(published, sealedCount);
    assert.equal((await database.getAll("SELECT title FROM notes")).length, 1);
  } finally {
    await notes.close().catch(() => {});
    await database.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("failed observation cleanup remains owned until explicit close retry releases only its debt", { timeout: 30_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "notes-close-retry-"));
  const database = await openClient(join(root, "client.sqlite"));
  const id = randomUUID();
  const listeners = new Set<() => void>();
  const attempts: number[] = [];
  const access: NotesAccess = {
    current: allowed.current,
    subscribe(changed) {
      const index = attempts.length;
      attempts.push(0);
      listeners.add(changed);
      return () => {
        attempts[index] = (attempts[index] ?? 0) + 1;
        if (index === 0 && attempts[index] === 1) { throw new Error("One-shot access unsubscribe failure"); }
        listeners.delete(changed);
      };
    },
  };
  const notes = createNotesClient(database, access);
  try {
    await projection(database, id, "original", 1);
    assert.deepEqual(await notes.saveDraft({ noteId: id, title: "retained draft", expectedDraftRevision: 0 }),
      { kind: "saved", revision: 1 });
    let published = 0;
    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    notes.watch(id, () => { published++; first.resolve(); });
    notes.watch(id, () => { published++; second.resolve(); });
    await Promise.all([first.promise, second.promise]);
    const closing = notes.close();
    assert.equal(notes.close(), closing, "concurrent callers join the same attempt");
    await assert.rejects(closing, /cleanup failed after tracked work settled/);
    assert.deepEqual(attempts, [1, 1], "failure does not prevent other subscriptions from releasing");
    assert.equal(listeners.size, 1, "the failed unsubscribe is still owned");
    assert.equal(database.closed, false, "facade close never releases the borrowed store");
    const sealedCount = published;
    for (const changed of listeners) { changed(); }
    assert.deepEqual(await notes.saveDraft({ noteId: id, title: "late write", expectedDraftRevision: 1 }),
      { kind: "refused", reason: { code: "notes.scope-closed" } });
    assert.equal(published, sealedCount, "late callbacks remain fenced while cleanup is retryable");
    const retry = notes.close();
    assert.notEqual(retry, closing);
    assert.equal(notes.close(), retry);
    await retry;
    assert.equal(notes.close(), retry, "successful closure remains settled");
    assert.deepEqual(attempts, [2, 1], "retry invokes only the retained failed unsubscribe");
    assert.equal(listeners.size, 0);
    await projection(database, id, "after facade close", 2);
    assert.equal((await database.getAll<{ title: string }>("SELECT title FROM notes WHERE id = ?", [id]))[0]?.title,
      "after facade close");
    assert.equal((await database.getAll<{ title: string }>("SELECT title FROM note_drafts WHERE id = ?", [id]))[0]?.title,
      "retained draft");
    assert.equal(published, sealedCount, "released observations publish no further native changes");
  } finally {
    await notes.close();
    await database.close();
    await rm(root, { recursive: true, force: true });
  }
});
