import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import type { Pool } from "pg";
import { settleUpload } from "@agent-teams/sync-foundation";
import type { CommandUpload, PendingUpload } from "@agent-teams/sync-foundation";
import type { NotesAuthorityTestHandle } from "./authority.composition-contracts.ts";
import type { Outcome, RenameIntent } from "./notes-command.contracts.ts";
import { directNotesReader } from "./notes-direct-read.ts";
import { parseNoteOutcomeLookup } from "./notes-recovery.validation.ts";
import type { NotesProjectionRead, NotesReader } from "./notes-reader.contracts.ts";
import { eventually, flowEvidence } from "./replication.test-support.ts";

export async function ownerPost(authority: NotesAuthorityTestHandle, path: string, value: unknown) {
  const response = await fetch(authority.api + path, {
    method: "POST",
    headers: { Authorization: "Bearer " + authority.session, "Content-Type": "application/json" },
    body: JSON.stringify(value),
    signal: AbortSignal.timeout(5_000),
  });
  assert.equal(response.status, 200);
  const result: unknown = await response.json();
  return result;
}

export async function assertProjection(
  reader: NotesReader,
  noteId: string,
  source: "owner" | "cached",
  title: string,
  revision: number,
) {
  const value = await reader.read(noteId);
  assert.equal(value.kind, "available");
  assert.equal(value.source, source);
  assert.equal(
    value.freshness,
    source === "owner" ? "snapshot-at-read" : "replication-unconfirmed",
  );
  assert.deepEqual(value.projection, { title, revision });
}

/** Same owner mutation/receipt journey, also executed inside the isolated Linux worker. */
export async function directOwnerJourney(
  pool: Pool,
  authority: NotesAuthorityTestHandle,
  t: TestContext,
  evidence: string,
) {
  const noteId = randomUUID();
  const command = {
    requestId: randomUUID(),
    noteId,
    expectedRevision: 1,
    title: "direct committed",
  };
  let completed = false;
  let ownerReceiptConfirmed = false;
  const pending: PendingUpload<RenameIntent> = {
    command,
    async complete() {
      assert.ok(ownerReceiptConfirmed, "completion follows durable owner receipt confirmation");
      completed = true;
    },
  };
  const upload: CommandUpload<RenameIntent, Outcome> = {
    async submit(value) {
      const outcome = await ownerPost(authority, "/rename", value);
      assert.equal(outcome, "committed");
      return outcome;
    },
    async persistReceipt(value, outcome) {
      // The owner already committed its receipt with the mutation. Confirm that
      // durable receipt; this reference does not add independent client custody.
      const confirmation = parseNoteOutcomeLookup(
        await ownerPost(authority, "/notes/recovery/outcome", { format: "legacy", command: value }),
      );
      assert.equal(confirmation.kind, "settled");
      assert.deepEqual(confirmation.receipt.original, { format: "legacy", command: value });
      assert.deepEqual(confirmation.receipt.request, {
        targetId: authority.readAccess(authority.session).targetId,
        actorId: "fixture-owner",
        descriptor: "notes.rename.v1",
        requestId: value.requestId,
      });
      assert.deepEqual(confirmation.receipt.result, { status: outcome, acceptedRevision: 2 });
      assert.deepEqual(
        (
          await pool.query(
            "SELECT status FROM command_receipts WHERE actor = 'fixture-owner' AND request_id = $1",
            [value.requestId],
          )
        ).rows,
        [{ status: outcome }],
      );
      ownerReceiptConfirmed = true;
    },
  };
  await pool.query(
    "INSERT INTO notes (id, owner_id, title, revision) VALUES ($1, 'fixture-owner', 'direct original', 1)",
    [noteId],
  );
  const direct = directNotesReader(pool, authority.readAccess(authority.session));
  const seen: NotesProjectionRead[] = [];
  const watch = direct.reader.watch(noteId, (value) => {
    seen.push(value);
  });
  try {
    await eventually(
      async () =>
        seen.some((value) => value.kind === "available" && value.projection?.revision === 1),
      "initial owner snapshot",
    );
    await assertProjection(direct.reader, noteId, "owner", "direct original", 1);
    authority.loseNextAcknowledgement();
    await assert.rejects(() => settleUpload(pending, upload), TypeError);
    assert.equal(completed, false, "an unknown acknowledgement cannot complete the command");
    assert.equal(ownerReceiptConfirmed, false);
    await eventually(
      async () =>
        seen.some((value) => value.kind === "available" && value.projection?.revision === 2),
      "commit notification authorized reread",
    );
    const result = parseNoteOutcomeLookup(
      await ownerPost(authority, "/notes/recovery/outcome", {
        format: "legacy",
        command,
      }),
    );
    assert.equal(result.kind, "settled");
    assert.deepEqual(result.receipt.original, { format: "legacy", command });
    assert.deepEqual(result.receipt.result, { status: "committed", acceptedRevision: 2 });
    assert.deepEqual(result.receipt.request, {
      targetId: authority.readAccess(authority.session).targetId,
      actorId: "fixture-owner",
      descriptor: "notes.rename.v1",
      requestId: command.requestId,
    });
    assert.deepEqual(result.receipt.retention, { kind: "legacy-unqualified" });
    assert.equal(completed, false, "an owner lookup alone does not acknowledge the caller");
    await settleUpload(pending, upload);
    assert.equal(completed, true);
    await assertProjection(direct.reader, noteId, "owner", "direct committed", 2);
    assert.equal(authority.attempts.get(command.requestId), 2);
    const other = directNotesReader(pool, authority.readAccess(authority.otherSession));
    try {
      const hidden = await other.reader.read(noteId);
      assert.equal(hidden.kind, "available");
      assert.equal(hidden.projection, null, "another actor learns no note data");
    } finally {
      await other.close();
    }
    authority.setSessionAccess(authority.session, { allowed: false });
    await eventually(
      async () => seen.at(-1)?.kind === "unavailable",
      "access revocation invalidates the direct view",
    );
    assert.deepEqual(await direct.reader.read(noteId), {
      kind: "unavailable",
      source: "unavailable",
      freshness: "unconfirmed",
      reason: { code: "notes.access-expired" },
    });
    await watch.close();
    const count = seen.length;
    await pool.query(
      "UPDATE notes SET title = 'after close', revision = revision + 1 WHERE id = $1",
      [noteId],
    );
    await pool.query("SELECT pg_sleep(0.05)");
    assert.equal(seen.length, count, "closed watches deliver no late values");
    await flowEvidence(t, evidence, {
      noteId,
      requestId: command.requestId,
      ownerRevisionBeforeClose: 2,
      attempts: authority.attempts.get(command.requestId),
      notificationObserved: true,
      lostAckResolvedByExistingOwner: true,
      portableSettlement: "lost-ack-incomplete; same-ID-replay-completed",
      receiptCustody: "existing-owner-transaction",
      source: "owner",
      result,
    });
  } finally {
    await direct.close();
  }
}
