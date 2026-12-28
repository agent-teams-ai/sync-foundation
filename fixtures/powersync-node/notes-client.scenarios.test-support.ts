import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";
import { ResolvedTable, Schema } from "@powersync/common";
import type { CommonPowerSyncDatabase } from "@powersync/common";
import { createPowerSyncUploader } from "@agent-teams/sync-foundation/powersync";
import { uploadOptions } from "./notes.ts";
import { openClient, uploadOne } from "./client.ts";
import { createNotesClient } from "./notes-client.ts";
import type { DraftAdmission, NoteRead, NotesAccess } from "./notes-client.contracts.ts";
import type { Outcome, RenameIntent } from "./notes.ts";
import { createNotesClient as createPortableNotesClient } from "./notes-client.application.ts";
import { nativeNotesRequestId } from "./notes-native-id.ts";

export const allowed: NotesAccess = {
  current: () => ({ kind: "allowed", expiresAt: Date.now() + 60_000 }),
  subscribe: () => () => {},
};

/** Native client setup only; real projection delivery is qualified by service/browser E2E. */
export async function projection(
  database: CommonPowerSyncDatabase,
  id: string,
  title: string,
  revision: number,
) {
  await database.execute("INSERT OR REPLACE INTO notes (id, title, revision) VALUES (?, ?, ?)", [
    id,
    title,
    revision,
  ]);
  const setup = await database.getNextCrudTransaction();
  assert.ok(setup !== null && setup.crud.every((entry) => entry.table === "notes"));
  await setup.complete();
}

export function admitted(result: DraftAdmission) {
  assert.equal(result.kind, "admitted");
  return result;
}

export function available(result: NoteRead) {
  assert.equal(result.kind, "available");
  return result.value;
}

async function receiptLookupPlans(database: CommonPowerSyncDatabase, noteId: string) {
  // Explain the same predicates and ordering used for retained identity and
  // latest receipt reads. Public views must use the declared compound indexes.
  const identity = await database.getAll<{ detail: string }>(
    "EXPLAIN QUERY PLAN SELECT id FROM receipts WHERE note_id = ? AND draft_revision = ? AND resolution_of IS ? AND (? IS NULL OR expected_revision = ?)",
    [noteId, 1, null, null, null],
  );
  const latest = await database.getAll<{ detail: string }>(
    "EXPLAIN QUERY PLAN SELECT id, draft_revision, submitted_title, expected_revision, accepted_revision, status FROM receipts WHERE note_id = ? AND draft_revision IS NOT NULL ORDER BY admission_order DESC LIMIT 1",
    [noteId],
  );
  return {
    identity: identity.map((row) => row.detail).join("\n"),
    latest: latest.map((row) => row.detail).join("\n"),
  };
}

export async function nativeTransactionIds(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "notes-native-platform-"));
  try {
    for (const mode of ["native", "invalid", "closing"] as const) {
      await t.test(mode, async () => {
        const database = await openClient(join(root, mode + ".sqlite"));
        const entered = Promise.withResolvers<void>();
        const released = Promise.withResolvers<void>();
        let identitySettled = false;
        let calls = 0;
        const notes = createPortableNotesClient(database, allowed, {
          async createRequestId(reader) {
            calls++;
            entered.resolve();
            if (mode === "closing") {
              await released.promise;
            }
            try {
              return mode === "invalid" ? "invalid" : await nativeNotesRequestId(reader);
            } finally {
              identitySettled = true;
            }
          },
        });
        try {
          const id = randomUUID();
          await projection(database, id, "initial", 1);
          assert.equal(
            (await notes.saveDraft({ noteId: id, title: "draft", expectedDraftRevision: 0 })).kind,
            "saved",
          );
          const pending = notes.submitDraft({ noteId: id, draftRevision: 1 });
          let closing: Promise<void> | undefined;
          if (mode === "closing") {
            await entered.promise;
            closing = (async () => {
              await notes.close();
              assert.equal(identitySettled, true, "close must drain the platform work");
            })();
            released.resolve();
          }
          const result = await pending;
          if (mode === "native") {
            assert.equal(result.kind, "admitted");
            const repeated = await notes.submitDraft({ noteId: id, draftRevision: 1 });
            assert.equal(repeated.kind, "admitted");
            assert.equal(repeated.requestId, result.requestId);
            assert.equal(
              calls,
              1,
              "repeat reads the retained admission instead of creating another identity",
            );
            assert.match(
              result.requestId,
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu,
            );
          } else {
            assert.deepEqual(result, {
              kind: "refused",
              reason: {
                code: mode === "closing" ? "notes.scope-closed" : "notes.storage-unavailable",
              },
            });
            assert.equal(await database.getNextCrudTransaction(), null);
            assert.deepEqual(await database.getAll("SELECT id FROM receipts"), []);
          }
          await closing;
        } finally {
          released.resolve();
          await notes.close();
          await database.close();
        }
      });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function lostOwnerAcknowledgement(owner: DatabaseSync, originalIdentity: string) {
  let loseAcknowledgement = true;
  return async (command: RenameIntent): Promise<Outcome> => {
    assert.equal(command.requestId, originalIdentity);
    assert.equal(command.title, "first offline");
    owner.exec("BEGIN");
    let status: Outcome;
    try {
      const receipt = owner
        .prepare("SELECT status FROM receipts WHERE id = ?")
        .get(command.requestId);
      if (receipt === undefined) {
        const changed = owner
          .prepare(
            "UPDATE notes SET title = ?, revision = revision + 1 WHERE id = ? AND revision = ?",
          )
          .run(command.title, command.noteId, command.expectedRevision);
        status = changed.changes === 1 ? "committed" : "conflict";
        owner.prepare("INSERT INTO receipts VALUES (?, ?)").run(command.requestId, status);
      } else {
        assert.ok(receipt.status === "committed" || receipt.status === "conflict");
        status = receipt.status;
      }
      owner.exec("COMMIT");
    } catch (error) {
      owner.exec("ROLLBACK");
      throw error;
    }
    if (loseAcknowledgement) {
      loseAcknowledgement = false;
      throw new Error("lost owner acknowledgement");
    }
    return status;
  };
}

export async function retainedAuthoring(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "notes-authoring-"));
  const filename = join(root, "client.sqlite");
  const owner = new DatabaseSync(join(root, "owner.sqlite"));
  owner.exec(
    "CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL); CREATE TABLE receipts (id TEXT PRIMARY KEY, status TEXT NOT NULL);",
  );
  const id = randomUUID();
  owner.prepare("INSERT INTO notes VALUES (?, 'original', 1)").run(id);
  let database = await openClient(filename);
  let notes = createNotesClient(database, allowed);
  try {
    // Reproduce an already installed schema before receipt indexes existed,
    // using only the public schema API. Reopen must add indexes without losing
    // its committed draft, retained identity or native pending bytes.
    await database.updateSchema(
      new Schema(
        database.schema.tables.map((table) => new ResolvedTable({ ...table.options, indexes: [] })),
      ),
    );
    const beforeIndexes = await receiptLookupPlans(database, id);
    assert.doesNotMatch(beforeIndexes.identity, /USING INDEX .*note_draft_revision/);
    await projection(database, id, "original", 1);
    assert.deepEqual(
      await notes.saveDraft({ noteId: id, title: "first offline", expectedDraftRevision: 0 }),
      { kind: "saved", revision: 1 },
    );
    // Deliberately lose the local response after the native transaction commits.
    await notes.submitDraft({ noteId: id, draftRevision: 1 });
    const queued = await database.getNextCrudTransaction();
    assert.ok(queued !== null && queued.crud[0] !== undefined);
    const originalIdentity = queued.crud[0].id;
    assert.deepEqual(
      await notes.saveDraft({
        noteId: id,
        title: "newer retained text",
        expectedDraftRevision: 1,
      }),
      { kind: "saved", revision: 2 },
    );
    assert.deepEqual(
      await notes.saveDraft({ noteId: id, title: "late old autosave", expectedDraftRevision: 1 }),
      { kind: "refused", reason: { code: "notes.stale-draft", currentRevision: 2 } },
    );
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
    assert.deepEqual(await notes.submitDraft({ noteId: id, draftRevision: 1 }), {
      kind: "admitted",
      requestId: originalIdentity,
      repeated: true,
    });
    const submit = lostOwnerAcknowledgement(owner, originalIdentity);
    await assert.rejects(uploadOne(database, submit), /lost owner acknowledgement/);
    assert.equal(available(await notes.read(id)).submission?.state, "pending-or-unknown");
    const receiptVisible = Promise.withResolvers<NoteRead>();
    const nextDraftEnabled = Promise.withResolvers<NoteRead>();
    const allowCompletion = Promise.withResolvers<void>();
    const observation = notes.watch(id, (value) => {
      if (value.kind === "available" && value.value.submission?.state === "committed") {
        if (value.value.reason?.code === "notes.pending-command") {
          receiptVisible.resolve(value);
        }
        if (value.value.actions.includes("submit")) {
          nextDraftEnabled.resolve(value);
        }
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
    assert.equal(
      accepted.draft.baseRevision,
      1,
      "a draft saved before settlement keeps its original base",
    );
    assert.deepEqual(
      await database.getAll("SELECT accepted_revision, draft_revision FROM receipts"),
      [{ accepted_revision: 2, draft_revision: 1 }],
    );
    await projection(database, id, "first offline", 2);
    assert.equal(available(await notes.read(id)).submission?.observation, "observed");
    await notes.close();
    await database.close();
    database = await openClient(filename);
    notes = createNotesClient(database, allowed);
    assert.equal(available(await notes.read(id)).draft?.title, "newer retained text");
    assert.equal(available(await notes.read(id)).draft?.baseRevision, 1);
    assert.deepEqual(await notes.submitDraft({ noteId: id, draftRevision: 1 }), {
      kind: "admitted",
      requestId: originalIdentity,
      repeated: true,
    });
    assert.deepEqual(
      { ...owner.prepare("SELECT title, revision FROM notes WHERE id = ?").get(id) },
      { title: "first offline", revision: 2 },
    );
    assert.equal(owner.prepare("SELECT COUNT(*) AS count FROM receipts").get()?.count, 1);
  } finally {
    await notes.close();
    await database.close();
    owner.close();
    await rm(root, { recursive: true, force: true });
  }
}

export async function savedFormats() {
  const root = await mkdtemp(join(tmpdir(), "notes-evolution-"));
  const filename = join(root, "client.sqlite");
  let database = await openClient(filename, 1);
  let notes = createNotesClient(database, allowed, { version: 1 });
  const id = randomUUID();
  try {
    await projection(database, id, "original", 1);
    await notes.saveDraft({ noteId: id, title: "version one text", expectedDraftRevision: 0 });
    await notes.close();
    await database.close();
    database = await openClient(filename, 2);
    let active = true;
    const listeners = new Set<() => void>();
    const access: NotesAccess = {
      current: () =>
        active ? { kind: "allowed", expiresAt: Date.now() + 60_000 } : { kind: "denied" },
      subscribe: (changed) => {
        listeners.add(changed);
        return () => {
          listeners.delete(changed);
        };
      },
    };
    notes = createNotesClient(database, access, { version: 2 });
    assert.equal(available(await notes.read(id)).draft?.annotation, null);
    assert.deepEqual(
      await notes.saveDraft({ noteId: id, title: "version two text", expectedDraftRevision: 1 }),
      { kind: "saved", revision: 2 },
    );
    const first = Promise.withResolvers<NoteRead>();
    const sameRowChanged = Promise.withResolvers<NoteRead>();
    const expired = Promise.withResolvers<NoteRead>();
    let calls = 0;
    const subscription = notes.watch(id, (value) => {
      calls += 1;
      if (value.kind === "available") {
        first.resolve(value);
        if (value.value.draft?.annotation === "observed without changing row ID") {
          sameRowChanged.resolve(value);
        }
      } else {
        expired.resolve(value);
      }
    });
    await first.promise;
    await database.execute("UPDATE note_drafts SET annotation = ? WHERE id = ?", [
      "observed without changing row ID",
      id,
    ]);
    assert.equal(
      available(await sameRowChanged.promise).draft?.annotation,
      "observed without changing row ID",
    );
    await database.execute("UPDATE note_drafts SET format_version = 3 WHERE id = ?", [id]);
    const futureId = randomUUID();
    await database.execute(
      "INSERT INTO command_intents (id, schema_version, note_id, expected_revision, title) VALUES (?, 99, ?, 1, ?)",
      [futureId, id, "future queued text"],
    );
    const preserved = (await database.getNextCrudTransaction())?.crud;
    assert.equal(available(await notes.read(id)).reason?.code, "notes.unsupported-version");
    assert.deepEqual(
      await notes.saveDraft({ noteId: id, title: "must not replace", expectedDraftRevision: 2 }),
      { kind: "refused", reason: { code: "notes.unsupported-version" } },
    );
    const exported = await notes.exportDraft(id);
    assert.equal(exported.kind, "exported");
    assert.match(exported.text, /version two text/);
    assert.match(exported.text, /"complete": false/);
    active = false;
    for (const changed of listeners) {
      changed();
    }
    assert.deepEqual(await expired.promise, {
      kind: "unavailable",
      reason: { code: "notes.access-expired" },
    });
    assert.deepEqual(await notes.exportDraft(id), {
      kind: "refused",
      reason: { code: "notes.access-expired" },
    });
    await subscription.close();
    await notes.close();
    const sealedCalls = calls;
    active = true;
    for (const changed of listeners) {
      changed();
    }
    assert.equal(calls, sealedCalls);
    assert.deepEqual(await notes.read(id), {
      kind: "unavailable",
      reason: { code: "notes.scope-closed" },
    });
    assert.deepEqual((await database.getNextCrudTransaction())?.crud, preserved);
    assert.equal(
      (await database.getAll("SELECT title FROM note_drafts")).length,
      1,
      "borrowed database survived facade close",
    );
  } finally {
    await notes.close();
    await database.close();
    await rm(root, { recursive: true, force: true });
  }
}
