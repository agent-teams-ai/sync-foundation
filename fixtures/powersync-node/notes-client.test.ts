import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openClient, uploadOne } from "./client.ts";
import { createNotesClient } from "./notes-client.ts";
import type { NoteRead, NotesAccess } from "./notes-client.contracts.ts";
import { parseNotesLease } from "./notes-lease.ts";
import { BrowserFailure, parseLease } from "./browser-credentials.ts";
import {
  allowed,
  projection,
  admitted,
  available,
  nativeTransactionIds,
  retainedAuthoring,
  savedFormats,
} from "./notes-client.scenarios.test-support.ts";

await test("portable lease validation preserves the browser failure contract", () => {
  const lease = { actor: "fixture-owner", target: "native-target", expiresAt: 123 };
  assert.deepEqual(
    parseNotesLease(lease, { actor: "fixture-owner", target: "native-target" }),
    lease,
  );
  for (const value of [
    null,
    { ...lease, actor: "fixture-other" },
    { ...lease, target: "foreign" },
    { ...lease, expiresAt: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.equal(parseNotesLease(value, { actor: "fixture-owner", target: "native-target" }), null);
    assert.throws(
      () => parseLease(value, "owner", "native-target"),
      (error: unknown) =>
        error instanceof BrowserFailure && error.code === "browser.scope-mismatch",
    );
  }
});

await test(
  "native transaction IDs preserve one admission and fence close without a second owner",
  { timeout: 30_000 },
  nativeTransactionIds,
);

await test(
  "headless authoring preserves a newer draft and one original admission through lost responses and reopen",
  { timeout: 30_000 },
  retainedAuthoring,
);

await test("a fresh edit after observing its own accepted draft uses that base but never adopts a foreign revision silently", async () => {
  const root = await mkdtemp(join(tmpdir(), "notes-sequential-"));
  const database = await openClient(join(root, "client.sqlite"));
  const notes = createNotesClient(database, allowed);
  const id = randomUUID();
  try {
    await projection(database, id, "original", 1);
    await notes.saveDraft({ noteId: id, title: "first accepted value", expectedDraftRevision: 0 });
    admitted(await notes.submitDraft({ noteId: id, draftRevision: 1 }));
    await uploadOne(database, async (command) => {
      assert.equal(command.expectedRevision, 1);
      return "committed";
    });
    await projection(database, id, "first accepted value", 2);
    assert.deepEqual(
      await notes.saveDraft({
        noteId: id,
        title: "next intentional edit",
        expectedDraftRevision: 1,
      }),
      { kind: "saved", revision: 2 },
    );
    assert.equal(available(await notes.read(id)).draft?.baseRevision, 2);
    admitted(await notes.submitDraft({ noteId: id, draftRevision: 2 }));
    await uploadOne(database, async (command) => {
      assert.equal(command.expectedRevision, 2);
      return "committed";
    });
    await projection(database, id, "next intentional edit", 3);
    assert.equal(available(await notes.read(id)).submission?.observation, "observed");
    await projection(database, id, "a later foreign change", 4);
    await notes.saveDraft({ noteId: id, title: "retain my next text", expectedDraftRevision: 2 });
    assert.equal(available(await notes.read(id)).draft?.baseRevision, 2);
    admitted(await notes.submitDraft({ noteId: id, draftRevision: 3 }));
    await uploadOne(database, async (command) => {
      assert.equal(command.expectedRevision, 2);
      return "conflict";
    });
    assert.equal(available(await notes.read(id)).draft?.title, "retain my next text");
    assert.equal(available(await notes.read(id)).submission?.state, "conflict");
  } finally {
    await notes.close();
    await database.close();
    await rm(root, { recursive: true, force: true });
  }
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
    assert.deepEqual(
      await notes.resolveConflict({
        noteId: id,
        requestId: original.requestId,
        draftRevision: 1,
        observedRevision: 1,
      }),
      { kind: "refused", reason: { code: "notes.conflict-changed" } },
    );
    const input = {
      noteId: id,
      requestId: original.requestId,
      draftRevision: 1,
      observedRevision: 2,
    };
    const resolution = admitted(await notes.resolveConflict(input));
    assert.notEqual(resolution.requestId, original.requestId);
    assert.deepEqual(await notes.resolveConflict(input), { ...resolution, repeated: true });
    await notes.saveDraft({
      noteId: id,
      title: "later draft while resolving",
      expectedDraftRevision: 1,
    });
    await uploadOne(database, async (command) => {
      assert.equal(command.requestId, resolution.requestId);
      assert.equal(command.expectedRevision, 2);
      assert.equal(command.title, "my retained choice");
      return "committed";
    });
    await projection(database, id, "my retained choice", 3);
    assert.deepEqual(await notes.resolveConflict(input), { ...resolution, repeated: true });
    assert.deepEqual(await notes.submitDraft({ noteId: id, draftRevision: 1 }), {
      ...original,
      repeated: true,
    });
    assert.equal(available(await notes.read(id)).draft?.title, "later draft while resolving");
    assert.deepEqual(
      await database.getAll("SELECT status FROM receipts ORDER BY admission_order"),
      [{ status: "conflict" }, { status: "committed" }],
    );
  } finally {
    await notes.close();
    await database.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("open facade reports real SQLite write failure and rolls back admission without losing committed input", async () => {
  const root = await mkdtemp(join(tmpdir(), "notes-storage-"));
  const database = await openClient(join(root, "client.sqlite"));
  const notes = createNotesClient(database, allowed);
  const id = randomUUID();
  try {
    await projection(database, id, "original", 1);
    await notes.saveDraft({
      noteId: id,
      title: "durable before failure",
      expectedDraftRevision: 0,
    });
    await database.execute("PRAGMA query_only = ON");
    assert.deepEqual(
      await notes.saveDraft({ noteId: id, title: "not saved", expectedDraftRevision: 1 }),
      { kind: "refused", reason: { code: "notes.storage-unavailable" } },
    );
    assert.equal(available(await notes.read(id)).draft?.title, "durable before failure");
    await database.execute("PRAGMA query_only = OFF");
    await database.execute(
      "CREATE TEMP TRIGGER reject_note_admission INSTEAD OF INSERT ON command_intents BEGIN SELECT RAISE(ABORT, 'fixture admission fault'); END",
    );
    assert.deepEqual(await notes.submitDraft({ noteId: id, draftRevision: 1 }), {
      kind: "refused",
      reason: { code: "notes.storage-unavailable" },
    });
    assert.deepEqual(await database.getAll("SELECT id FROM receipts"), []);
    assert.equal(await database.getNextCrudTransaction(), null);
    assert.equal(available(await notes.read(id)).draft?.title, "durable before failure");
    await database.execute("DROP TRIGGER reject_note_admission");
    assert.equal(
      admitted(await notes.submitDraft({ noteId: id, draftRevision: 1 })).repeated,
      false,
    );
  } finally {
    await notes.close();
    await database.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test("bounded draft and native queue capacity preserve current text and reject stale concurrent admission", async () => {
  const root = await mkdtemp(join(tmpdir(), "notes-capacity-"));
  const database = await openClient(join(root, "client.sqlite"));
  const notes = createNotesClient(database, allowed);
  const ids = Array.from({ length: 9 }, () => randomUUID());
  try {
    for (const id of ids) {
      await projection(database, id, "original", 1);
    }
    for (const id of ids.slice(0, 8)) {
      assert.deepEqual(
        await notes.saveDraft({ noteId: id, title: "saved", expectedDraftRevision: 0 }),
        { kind: "saved", revision: 1 },
      );
    }
    const first = ids[0];
    const excess = ids[8];
    assert.ok(first !== undefined && excess !== undefined);
    const races = await Promise.all([
      notes.submitDraft({ noteId: first, draftRevision: 1 }),
      notes.submitDraft({ noteId: first, draftRevision: 1 }),
    ]);
    assert.equal(races.filter((result) => result.kind === "admitted").length, 1);
    assert.deepEqual(
      races.find((result) => result.kind === "refused"),
      { kind: "refused", reason: { code: "notes.admission-busy" } },
    );
    for (const id of ids.slice(1, 8)) {
      admitted(await notes.submitDraft({ noteId: id, draftRevision: 1 }));
    }
    assert.equal((await database.getUploadQueueStats()).count, 8);
    assert.deepEqual(
      await notes.saveDraft({ noteId: excess, title: "outside bound", expectedDraftRevision: 0 }),
      { kind: "refused", reason: { code: "notes.draft-capacity" } },
    );
    assert.deepEqual(
      await notes.saveDraft({
        noteId: first,
        title: "new text at capacity",
        expectedDraftRevision: 1,
      }),
      { kind: "saved", revision: 2 },
    );
    assert.deepEqual(await notes.submitDraft({ noteId: first, draftRevision: 2 }), {
      kind: "refused",
      reason: { code: "notes.queue-capacity" },
    });
    assert.equal(available(await notes.read(first)).draft?.title, "new text at capacity");
  } finally {
    await notes.close();
    await database.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test(
  "supported saved formats reopen; unsupported work stays readable and expiry fences native observation and export",
  { timeout: 30_000 },
  savedFormats,
);

await test(
  "watch rechecks the Host lease at dispatch and cleanup failure still fences local calls",
  { timeout: 30_000 },
  async () => {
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
        if (checks === 2) {
          queueMicrotask(() => {
            active = false;
          });
        }
        return active ? { kind: "allowed", expiresAt: Date.now() + 60_000 } : { kind: "denied" };
      },
      subscribe: () => () => {
        throw new Error("TEST access listener cleanup failed");
      },
    };
    const notes = createNotesClient(database, access);
    try {
      await projection(database, id, "authorized content", 1);
      const first = Promise.withResolvers<NoteRead>();
      let published = 0;
      notes.watch(id, (value) => {
        published += 1;
        first.resolve(value);
      });
      assert.deepEqual(await first.promise, {
        kind: "unavailable",
        reason: { code: "notes.access-expired" },
      });
      active = true;
      const saving = notes.saveDraft({
        noteId: id,
        title: "in-flight text",
        expectedDraftRevision: 0,
      });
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
  },
);

await test(
  "failed observation cleanup remains owned until explicit close retry releases only its debt",
  { timeout: 30_000 },
  async () => {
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
          if (index === 0 && attempts[index] === 1) {
            throw new Error("One-shot access unsubscribe failure");
          }
          listeners.delete(changed);
        };
      },
    };
    const notes = createNotesClient(database, access);
    try {
      await projection(database, id, "original", 1);
      assert.deepEqual(
        await notes.saveDraft({ noteId: id, title: "retained draft", expectedDraftRevision: 0 }),
        { kind: "saved", revision: 1 },
      );
      let published = 0;
      const first = Promise.withResolvers<void>();
      const second = Promise.withResolvers<void>();
      notes.watch(id, () => {
        published++;
        first.resolve();
      });
      notes.watch(id, () => {
        published++;
        second.resolve();
      });
      await Promise.all([first.promise, second.promise]);
      const closing = notes.close();
      assert.equal(notes.close(), closing, "concurrent callers join the same attempt");
      await assert.rejects(closing, /cleanup failed after tracked work settled/);
      assert.deepEqual(
        attempts,
        [1, 1],
        "failure does not prevent other subscriptions from releasing",
      );
      assert.equal(listeners.size, 1, "the failed unsubscribe is still owned");
      assert.equal(database.closed, false, "facade close never releases the borrowed store");
      const sealedCount = published;
      for (const changed of listeners) {
        changed();
      }
      assert.deepEqual(
        await notes.saveDraft({ noteId: id, title: "late write", expectedDraftRevision: 1 }),
        { kind: "refused", reason: { code: "notes.scope-closed" } },
      );
      assert.equal(
        published,
        sealedCount,
        "late callbacks remain fenced while cleanup is retryable",
      );
      const retry = notes.close();
      assert.notEqual(retry, closing);
      assert.equal(notes.close(), retry);
      await retry;
      assert.equal(notes.close(), retry, "successful closure remains settled");
      assert.deepEqual(attempts, [2, 1], "retry invokes only the retained failed unsubscribe");
      assert.equal(listeners.size, 0);
      await projection(database, id, "after facade close", 2);
      assert.equal(
        (await database.getAll<{ title: string }>("SELECT title FROM notes WHERE id = ?", [id]))[0]
          ?.title,
        "after facade close",
      );
      assert.equal(
        (
          await database.getAll<{ title: string }>("SELECT title FROM note_drafts WHERE id = ?", [
            id,
          ])
        )[0]?.title,
        "retained draft",
      );
      assert.equal(
        published,
        sealedCount,
        "released observations publish no further native changes",
      );
    } finally {
      await notes.close();
      await database.close();
      await rm(root, { recursive: true, force: true });
    }
  },
);
