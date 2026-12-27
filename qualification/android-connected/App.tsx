import { assertNativeDecoder } from "./native-runtime.ts";
import React, { useEffect, useRef, useState } from "react";
import { Button, Text, TextInput, View } from "react-native";
import { PowerSyncDatabase } from "@powersync/react-native";
import { Schema, Table, column } from "@powersync/common";
import { createPowerSyncConnector } from "@agent-teams/sync-foundation/powersync";
import { createNotesTables, enqueue, uploadOptions } from "./notes/notes-data.ts";
import { createNotesClient } from "./notes/notes-client.application.ts";
import { nativeNotesRequestId } from "./notes/notes-native-id.ts";
import { createNoteAuthoritySubmission } from "./notes/notes-authority.transport.ts";
import type { NotesAccess } from "./notes/notes-client.contracts.ts";
import { parseNotesLease } from "./notes/notes-lease.ts";
import type { NotesLease } from "./notes/notes-lease.ts";

const target = "d19-mobile-target";
const api = "http://127.0.0.1:4174";
const endpoint = "http://127.0.0.1:8080";
const original = {
  requestId: "6bd370c2-07ce-4a62-89c8-9de14f528102",
  noteId: "6bd370c2-07ce-4a62-89c8-9de14f528103",
  expectedRevision: 1,
  title: "native connected original",
};
const otherId = "6bd370c2-07ce-4a62-89c8-9de14f528104";
const newer = "newer retained mobile draft";
const schema = new Schema({ ...createNotesTables(2), d19_witness: Table.createLocalOnly({
  actor: column.text, target: column.text, expires_at: column.integer, fifo: column.text, draft: column.text,
}) });
type Witness = { actor: unknown; target: unknown; expires_at: unknown; fifo: string; draft: string };
function must(condition: boolean, message: string): asserts condition {
  if (!condition) { throw new Error(message); }
}
async function until(predicate: () => Promise<boolean>, message: string) {
  const end = Date.now() + 90_000;
  while (Date.now() < end) {
    if (await predicate()) { return; }
    await new Promise<void>(resolve => setTimeout(resolve, 200));
  }
  throw new Error(message);
}
function parseLease(value: unknown, account: "owner" | "other", expectedTarget: string): NotesLease {
  const lease = parseNotesLease(value, { actor: account === "owner" ? "fixture-owner" : "fixture-other", target: expectedTarget });
  must(lease !== null, "SCOPE_REFUSED");
  return lease;
}
async function credentials(account: "owner" | "other", session: string) {
  // React Native uses whatwg-fetch, whose cache option appends a query
  // parameter to GET URLs. Keep the exact owner route and no-store HTTP policy.
  const response = await fetch(api + "/credentials", { headers: { Authorization: "Bearer " + session, "Cache-Control": "no-store" } });
  if (response.status === 401 || response.status === 403) { throw new Error("ACCESS_REFUSED"); }
  must(response.ok, "CREDENTIAL_HTTP_" + response.status);
  const value: unknown = await response.json();
  let lease: NotesLease;
  try { lease = parseLease(value, account, target); } catch { throw new Error("SCOPE_REFUSED"); }
  must(lease.expiresAt > Date.now() && typeof value === "object" && value !== null &&
    "endpoint" in value && value.endpoint === endpoint && "token" in value &&
    typeof value.token === "string" && value.token.length > 0,
    "exact native endpoint and admitted lease");
  return { lease, credentials: { endpoint, token: value.token } };
}
async function unreachable(url: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    let response: Response;
    try { response = await fetch(url, { signal: controller.signal, headers: { "Cache-Control": "no-store" } }); }
    catch { return; }
    throw new Error("OFFLINE_HTTP_" + response.status);
  } finally { clearTimeout(timer); }
}
async function open(account: "owner" | "other") {
  assertNativeDecoder();
  const db = new PowerSyncDatabase({ schema, database: { dbFilename: target + "-" + account + ".db" } });
  await db.init();
  return db;
}
type Database = Awaited<ReturnType<typeof open>>;
async function fifo(db: Database) {
  const tx = await db.getNextCrudTransaction();
  must(tx !== null && tx.crud.length === 1, "one native FIFO head required");
  const item = tx.crud[0];
  must(item?.id === original.requestId && item.table === "command_intents" && item.opData?.note_id === original.noteId &&
    item.opData.title === original.title && item.opData.expected_revision === 1 && item.opData.schema_version === 1,
    "original native payload changed");
  return JSON.stringify({ id: item.id, table: item.table, op: item.op, data: item.opData });
}
async function note(db: Database, id: string, revision: number, title: string) {
  const row = await db.getOptional<{ title: string; revision: number }>("SELECT title, revision FROM notes WHERE id = ?", [id]);
  return row?.title === title && row.revision === revision;
}
function boundConnector(account: "owner" | "other", session: string, lost?: () => Promise<void>) {
  const submit = createNoteAuthoritySubmission(api, session);
  return createPowerSyncConnector({
    ...uploadOptions(async intent => {
      const result = await submit(intent);
      if (lost !== undefined) { must(result === "committed", "real receiver receipt"); await lost(); }
      return result;
    }),
    async fetchCredentials() { return (await credentials(account, session)).credentials; },
  });
}

class NativeJourney {
  private lease: NotesLease | null = null;
  private readonly access: NotesAccess = {
    current: () => this.lease !== null && this.lease.expiresAt > Date.now()
      ? { kind: "allowed", expiresAt: this.lease.expiresAt } : { kind: "denied" },
    subscribe: () => () => {},
  };
  private readonly client;
  private witness: Witness | null = null;
  constructor(private readonly db: Database) {
    this.client = createNotesClient(db, this.access, {
      createRequestId: nativeNotesRequestId,
    });
  }
  async initialize() {
    await nativeNotesRequestId(this.db);
    const row = await this.db.getOptional<Witness>("SELECT actor,target,expires_at,fifo,draft FROM d19_witness WHERE id='scope'");
    if (row === null) { return "D19_WAIT_INITIAL_SESSION"; }
    this.lease = parseLease({ actor: row.actor, target: row.target, expiresAt: row.expires_at }, "owner", target);
    this.witness = row;
    await unreachable(api + "/credentials");
    await unreachable(endpoint + "/probes/liveness");
    must(this.access.current().kind === "allowed", "cached scope expired");
    must(await fifo(this.db) === row.fifo, "original bytes changed after process death");
    const saved = await this.client.exportDraft(original.noteId);
    must(saved.kind === "exported" && saved.text === row.draft, "newer draft changed after process death");
    must((await this.db.getAll("SELECT id FROM receipts")).length === 0, "offline reopen fabricated receipt");
    return "D19_CONNECTED_REOPEN_READY";
  }
  async authenticateInitial(input: string) {
    const [session, otherSession] = input.split(",");
    must(typeof session === "string" && typeof otherSession === "string" && session.length === 36 && otherSession.length === 36, "two disposable sessions required");
    this.lease = (await credentials("owner", session)).lease;
    await this.db.connect(boundConnector("owner", session));
    await until(() => note(this.db, original.noteId, 1, "before"), "actual owner projection unavailable");
    const other = await open("other");
    try {
      await credentials("other", otherSession);
      await other.connect(boundConnector("other", otherSession));
      await until(() => note(other, otherId, 1, "foreign"), "actual other projection unavailable");
      must((await other.getAll("SELECT id FROM notes WHERE id = ?", [original.noteId])).length === 0, "foreign actor saw owner data");
      must((await this.db.getAll("SELECT id FROM notes WHERE id = ?", [otherId])).length === 0, "owner saw other actor data");
      must(await other.getNextCrudTransaction() === null, "other actor acquired FIFO");
    } finally { await other.disconnect(); await other.close(); }
    await this.db.disconnect();
    return "D19_CONNECTED_PROJECTED";
  }
  async queueOffline() {
    let phase = "API_OFFLINE";
    try {
      phase = "API_OFFLINE";
      await unreachable(api + "/credentials");
      phase = "SERVICE_OFFLINE";
      await unreachable(endpoint + "/probes/liveness");
      phase = "SCOPE";
      must(this.lease !== null && this.access.current().kind === "allowed", "local scope unavailable");
      phase = "INITIAL_DRAFT";
      const initial = await this.client.saveDraft({ noteId: original.noteId, title: original.title, expectedDraftRevision: 0 });
      must(initial.kind === "saved" && initial.revision === 1, "original draft admission");
      phase = "ENQUEUE";
      await enqueue(this.db, original);
      phase = "NEWER_DRAFT";
      const next = await this.client.saveDraft({ noteId: original.noteId, title: newer, expectedDraftRevision: 1 });
      must(next.kind === "saved" && next.revision === 2, "newer draft was not retained");
      phase = "EXPORT_DRAFT";
      const saved = await this.client.exportDraft(original.noteId);
      must(saved.kind === "exported", "newer draft export");
      phase = "FIFO";
      const bytes = await fifo(this.db);
      phase = "WITNESS";
      await this.db.execute("INSERT INTO d19_witness(id,actor,target,expires_at,fifo,draft) VALUES('scope',?,?,?,?,?)",
        [this.lease.actor, target, this.lease.expiresAt, bytes, saved.text]);
      phase = "RECEIPT_ABSENT";
      must((await this.db.getAll("SELECT id FROM receipts")).length === 0, "offline queue fabricated receipt");
      phase = "CLIENT_CLOSE";
      await this.client.close();
      phase = "DATABASE_CLOSE";
      await this.db.close();
      return "D19_CONNECTED_QUEUED";
    } catch (error) {
      // Only the fixed fixture phase crosses the UI boundary, not arbitrary error details.
      const detail = error instanceof Error && /^OFFLINE_HTTP_[1-5][0-9]{2}$/u.test(error.message)
        ? "_" + error.message : "";
      throw new Error("QUEUE_" + phase + detail, { cause: error });
    }
  }
  async reconnect(session: string) {
    const witness = this.witness;
    must(witness !== null, "no recovered scope");
    try { this.lease = (await credentials("owner", session)).lease; }
    catch (error) {
      this.lease = null;
      await this.db.execute("UPDATE d19_witness SET expires_at=0 WHERE id='scope'");
      must(await fifo(this.db) === witness.fifo, "refusal modified native FIFO");
      must((await this.db.getAll("SELECT id FROM receipts")).length === 0, "refusal fabricated receipt");
      const denied = await this.client.saveDraft({ noteId: original.noteId, title: "must not save", expectedDraftRevision: 2 });
      must(denied.kind === "refused" && denied.reason.code === "notes.access-expired", "revoked scope still writable");
      if (error instanceof Error && (error.message === "ACCESS_REFUSED" || error.message === "SCOPE_REFUSED")) {
        return "D19_CONNECTED_" + error.message;
      }
      throw error;
    }
    await this.db.execute("UPDATE d19_witness SET expires_at=? WHERE id='scope'", [this.lease.expiresAt]);
    must(await fifo(this.db) === witness.fifo, "new credentials rewrote FIFO");
    let lost = false;
    let calls = 0;
    await this.db.connect(boundConnector("owner", session, async () => {
      calls++;
      if (!lost) {
        lost = true;
        throw new Error("TEST lost real committed response before native ACK");
      }
    }));
    await until(async () => await this.db.getNextCrudTransaction() === null &&
      await note(this.db, original.noteId, 2, original.title), "native worker did not settle original");
    must(lost && calls >= 2, "native worker did not retry lost committed receipt");
    const receipt = await this.db.getOptional<{ status: string }>("SELECT status FROM receipts WHERE id=?", [original.requestId]);
    must(receipt?.status === "committed", "native terminal receipt absent");
    const draft = await this.client.exportDraft(original.noteId);
    must(draft.kind === "exported" && draft.text === witness.draft, "newer draft changed after settlement");
    await this.db.disconnect();
    await this.client.close();
    await this.db.close();
    return "D19_CONNECTED_SETTLED";
  }
}

export default function App() {
  const journey = useRef<NativeJourney | null>(null);
  const [status, setStatus] = useState("D19_CONNECTED_RUNNING");
  const [session, setSession] = useState("");
  // Expose a bounded fixture diagnostic, never a session, token, HTTP body or
  // arbitrary native error text, to the installed-app automation observer.
  const fail = (error: unknown) => {
    const message = error instanceof Error ? error.message : "";
    const codes: Readonly<Record<string, string>> = {
      "two disposable sessions required": "SESSION_INPUT",
      "Native request identity unavailable": "NATIVE_IDENTITY",
      "native.decoder.invalid": "NATIVE_DECODER",
      "ACCESS_REFUSED": "ACCESS_REFUSED",
      "SCOPE_REFUSED": "SCOPE_REFUSED",
      "exact native endpoint and admitted lease": "CREDENTIAL_LEASE",
      "Network request failed": "NETWORK_REQUEST",
      "actual owner projection unavailable": "OWNER_PROJECTION",
      "actual other projection unavailable": "OTHER_PROJECTION",
      "foreign actor saw owner data": "FOREIGN_PROJECTION",
      "owner saw other actor data": "OWNER_PROJECTION_LEAK",
      "other actor acquired FIFO": "FOREIGN_FIFO",
    };
    const code = /^(?:CREDENTIAL_HTTP_[1-5][0-9]{2}|QUEUE_(?:API_OFFLINE(?:_OFFLINE_HTTP_[1-5][0-9]{2})?|SERVICE_OFFLINE(?:_OFFLINE_HTTP_[1-5][0-9]{2})?|SCOPE|INITIAL_DRAFT|ENQUEUE|NEWER_DRAFT|EXPORT_DRAFT|FIFO|WITNESS|RECEIPT_ABSENT|CLIENT_CLOSE|DATABASE_CLOSE))$/u.test(message)
      ? message : Object.hasOwn(codes, message) ? codes[message] : "UNCLASSIFIED";
    setStatus("D19_CONNECTED_FAILED " + code);
  };
  useEffect(() => {
    void open("owner").then(async db => {
      const value = new NativeJourney(db);
      journey.current = value;
      setStatus(await value.initialize());
    }).catch(fail);
  }, []);
  const run = (work: (value: NativeJourney) => Promise<string>) => {
    const value = journey.current;
    if (value === null) { return; }
    setStatus("D19_CONNECTED_RUNNING");
    void work(value).then(setStatus, fail);
  };
  const initial = status === "D19_WAIT_INITIAL_SESSION";
  const needsSession = initial || status === "D19_CONNECTED_REOPEN_READY" ||
    status === "D19_CONNECTED_ACCESS_REFUSED" || status === "D19_CONNECTED_SCOPE_REFUSED";
  return <View style={{ flex: 1, padding: 36, justifyContent: "center", gap: 12 }}>
    <Text accessibilityLabel={status}>{status}</Text>
    {needsSession && <>
      <TextInput accessibilityLabel="d19-session" secureTextEntry value={session} onChangeText={setSession}
        autoCapitalize="none" autoCorrect={false} style={{ borderWidth: 1, padding: 10 }} />
      <Button accessibilityLabel="d19-authenticate" title="Authenticate" onPress={() => {
        const input = session; setSession("");
        run(value => initial ? value.authenticateInitial(input) : value.reconnect(input));
      }} />
    </>}
    {status === "D19_CONNECTED_PROJECTED" && <Button accessibilityLabel="d19-queue" title="Queue offline" onPress={() => run(value => value.queueOffline())} />}
  </View>;
}
