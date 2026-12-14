import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { PowerSyncDatabase } from "@powersync/react-native";
import { createNotesSchema, enqueue, uploadOne } from "./notes/notes";

const original = {
  requestId: "6bd370c2-07ce-4a62-89c8-9de14f528102",
  noteId: "6bd370c2-07ce-4a62-89c8-9de14f528103",
  expectedRevision: 1,
  title: "native original",
};

function must(condition: boolean, message: string): asserts condition {
  if (!condition) { throw new Error(message); }
}

async function open(filename: string) {
  const db = new PowerSyncDatabase({ schema: createNotesSchema(2), database: { dbFilename: filename } });
  await db.init();
  return db;
}

async function originalBytes(db: Awaited<ReturnType<typeof open>>) {
  const tx = await db.getNextCrudTransaction();
  must(tx !== null && tx.crud.length === 1, "one native FIFO head required");
  const entry = tx.crud[0];
  must(entry?.id === original.requestId && entry.table === "command_intents", "original identity changed");
  must(entry.opData?.note_id === original.noteId && entry.opData.expected_revision === 1 &&
    entry.opData.title === original.title && entry.opData.schema_version === 1, "original payload changed");
  return JSON.stringify({ id: entry.id, table: entry.table, op: entry.op, data: entry.opData });
}

async function qualify() {
  const db = await open("notes-owner.db");
  const other = await open("notes-other.db");
  try {
    const retained = await db.getAll<{ title: string; revision: number }>(
      "SELECT title, revision FROM note_drafts WHERE id = ?", [original.noteId]);
    const first = retained.length === 0;
    if (first) {
      must(await db.getNextCrudTransaction() === null, "unexpected queue on first launch");
      await enqueue(db, original);
      await db.execute("INSERT INTO note_drafts (id, format_version, title, revision, base_revision) VALUES (?, 2, ?, 2, 1)",
        [original.noteId, "newer native draft"]);
    }
    const bytes = await originalBytes(db);
    const drafts = await db.getAll<{ title: string; revision: number }>(
      "SELECT title, revision FROM note_drafts WHERE id = ?", [original.noteId]);
    must(drafts.length === 1 && drafts[0]?.title === "newer native draft" && drafts[0]?.revision === 2,
      "newer draft was lost");
    must(await other.getNextCrudTransaction() === null, "foreign FIFO visible");
    must((await other.getAll("SELECT id FROM note_drafts")).length === 0, "foreign draft visible");
    // Exercise the exact packed SDK's real uploader with an unavailable owner.
    // No receipt or remote business mutation is fabricated in this preflight.
    let attempted = 0;
    let refused = false;
    try {
      await uploadOne(db, async command => {
        attempted++;
        must(command.requestId === original.requestId && command.title === original.title, "wrong command");
        throw new Error("TEST owner unavailable");
      });
    } catch (error) { refused = error instanceof Error && error.message === "TEST owner unavailable"; }
    must(refused && attempted === 1, "unavailable owner was not refused");
    must(await originalBytes(db) === bytes, "refusal acknowledged the native FIFO");
    must((await db.getAll("SELECT id FROM receipts")).length === 0, "fabricated receipt");
    // Test-only native evidence, observed from the actual app container after
    // the process exits. This is not a second queue or a receipt store.
    await db.execute("CREATE TABLE IF NOT EXISTS d19_native_witness (phase TEXT PRIMARY KEY, fifo TEXT NOT NULL)");
    const phase = first ? "initial" : "reopened";
    await db.execute("INSERT INTO d19_native_witness (phase, fifo) VALUES (?, ?)", [phase, bytes]);
    return first ? "D19_NATIVE_INITIAL_READY" : "D19_NATIVE_REOPEN_READY";
  } finally { await Promise.all([db.close(), other.close()]); }
}

export default function App() {
  const [status, setStatus] = useState("D19_NATIVE_RUNNING");
  useEffect(() => {
    void qualify().then(setStatus, error => { setStatus("D19_NATIVE_FAILED " + String(error)); });
  }, []);
  return <View style={{ flex: 1, padding: 32, justifyContent: "center" }}>
    <Text testID="d19-status" accessibilityLabel={status}>{status}</Text>
  </View>;
}
