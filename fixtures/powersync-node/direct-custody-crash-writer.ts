import assert from "node:assert/strict";
import { DirectNotesCustody } from "./notes-direct-custody.ts";
import { parseNoteAuthorityRead } from "./notes-recovery.validation.ts";

const [filename, noteId, requestId, rawOwner, rawExpiry] = process.argv.slice(2);
assert.ok(filename !== undefined && noteId !== undefined && requestId !== undefined && rawOwner !== undefined && rawExpiry !== undefined);
const parsed: unknown = JSON.parse(rawOwner);
const owner = parseNoteAuthorityRead(parsed);
assert.equal(owner.kind, "available");
const expiresAt = Number(rawExpiry);
const custody = await DirectNotesCustody.open(filename, {
  binding: { targetId: owner.targetId, actorId: owner.actorId, noteId },
  now: Date.now,
  assertCurrent() { assert.ok(Date.now() < expiresAt); },
}, { kind: "fresh", owner });
custody.saveDraft("direct crash original", 1, 0);
custody.admitDraft(1, requestId);
custody.saveDraft("direct newer draft", 1, 1);
assert.ok(process.send !== undefined);
process.send("queued");
// The parent owns the IPC witness and intentional process loss.
await new Promise<void>(() => { setInterval(() => {}, 1_000); });
