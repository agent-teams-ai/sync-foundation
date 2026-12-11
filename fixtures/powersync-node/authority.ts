import { createServer } from "node:http";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import type { Pool } from "pg";
import { createAuthorityRecovery, inspectAuthorityRecovery, legacyNotesTarget, requireAuthorityRecovery } from "./authority-recovery.ts";
import type { AuthorityCommandScope, AuthorityRecovery } from "./authority-recovery.ts";
import { collectAuthorityReceipts, initializeAuthorityReceipts, renameAtAuthority, resolveAuthorityOutcome } from "./authority-receipts.ts";
import { NotesRecoveryFailure, recoveryContractFailure } from "./notes-recovery.failure.ts";
import { parseRecordedNoteRename, recoveryRecord } from "./notes-recovery.validation.ts";
import type { NotesAuthorityAccessGate, NotesAuthorityOptions, NotesAuthorityTestHandle } from "./authority.composition-contracts.ts";
import type { RecordedNoteRename } from "./notes-recovery.contracts.ts";

interface SessionAccess {
  readonly actor: "fixture-owner" | "fixture-other";
  readonly allowed: boolean;
  readonly expiresAt: number;
}

class AuthorityAccessDenied extends Error {
  readonly status: 401 | 403;
  constructor(status: 401 | 403) { super("Reference access is unavailable"); this.status = status; }
}

function createSessions(gate: NotesAuthorityAccessGate | undefined) {
  const listeners = new Map<string, Set<() => void>>();
  const changed = (identity: string) => { for (const listener of listeners.get(identity) ?? []) { listener(); } };
  const session = randomUUID();
  const otherSession = randomUUID();
  const sessions = new Map<string, SessionAccess>([
    [session, { actor: "fixture-owner", allowed: true, expiresAt: Date.now() + 30 * 60_000 }],
    [otherSession, { actor: "fixture-other", allowed: true, expiresAt: Date.now() + 30 * 60_000 }],
  ]);
  const effective = (access: SessionAccess): SessionAccess => {
    if (gate === undefined) { return access; }
    const current = gate.access.current();
    return access.actor === gate.actorId && current.kind === "allowed"
      ? { ...access, expiresAt: Math.min(access.expiresAt, current.expiresAt) }
      : { ...access, allowed: false };
  };
  return {
    session, otherSession,
    require(identity: string): SessionAccess {
      const access = sessions.get(identity);
      if (access === undefined) { throw new AuthorityAccessDenied(401); }
      const current = effective(access);
      if (!current.allowed || current.expiresAt <= Date.now()) { throw new AuthorityAccessDenied(403); }
      return current;
    },
    setSessionAccess(identity: string, access: { readonly allowed: boolean; readonly expiresAt?: number }): void {
      const previous = sessions.get(identity);
      if (previous === undefined) { throw new Error("Unknown fixture session"); }
      sessions.set(identity, { ...previous, ...access });
      changed(identity);
    },
    rotateSession(account: "owner" | "other"): string {
      const actor = account === "owner" ? "fixture-owner" : "fixture-other";
      for (const [identity, access] of sessions) {
        if (access.actor === actor) { sessions.set(identity, { ...access, allowed: false }); changed(identity); }
      }
      const identity = randomUUID();
      sessions.set(identity, { actor, allowed: true, expiresAt: Date.now() + 30 * 60_000 });
      return identity;
    },
    subscribe(identity: string, listener: () => void): () => void {
      const entries = listeners.get(identity) ?? new Set<() => void>();
      listeners.set(identity, entries);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const emit = () => {
        clearTimeout(timer);
        const stored = sessions.get(identity);
        const access = stored === undefined ? undefined : effective(stored);
        if (access?.allowed === true && access.expiresAt > Date.now()) {
          timer = setTimeout(emit, Math.min(access.expiresAt - Date.now(), 2_147_483_647));
        }
        listener();
      };
      entries.add(emit);
      const unsubscribe = gate?.access.subscribe(emit);
      emit();
      return () => { unsubscribe?.(); clearTimeout(timer); entries.delete(emit); if (entries.size === 0) { listeners.delete(identity); } };
    },
    close(): void {
      for (const [identity, access] of sessions) { sessions.set(identity, { ...access, allowed: false }); changed(identity); }
    },
  };
}

interface AuthorityHttpState {
  readonly pool: Pool;
  readonly endpoint: string;
  readonly signingKey: Uint8Array;
  readonly targetId: string;
  readonly sessions: ReturnType<typeof createSessions>;
  readonly recovery: AuthorityRecovery | null;
  readonly attempts: Map<string, number>;
  loseNextCommit: boolean;
}

function json(res: ServerResponse, value: unknown, status = 200): void {
  res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
}

async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    const value: unknown = chunk;
    if (!Buffer.isBuffer(value)) { throw recoveryContractFailure(); }
    length += value.length;
    if (length > 4096) { throw recoveryContractFailure(); }
    chunks.push(value);
  }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  return value;
}

function renameInput(value: unknown): RecordedNoteRename {
  const source = recoveryRecord(value);
  return parseRecordedNoteRename({ format: "recovery" in source ? "bounded-v2" : "legacy", command: source });
}

function commandScope(state: AuthorityHttpState, req: IncomingMessage): AuthorityCommandScope {
  const authorization = req.headers.authorization;
  const identity = authorization?.startsWith("Bearer ") === true ? authorization.slice(7) : "";
  const access = state.sessions.require(identity);
  return {
    actor: access.actor, targetId: state.targetId, recovery: state.recovery,
    assertAccess: () => { state.sessions.require(identity); },
  };
}

async function credentials(state: AuthorityHttpState, scope: AuthorityCommandScope, req: IncomingMessage, res: ServerResponse) {
  const authorization = req.headers.authorization;
  const identity = authorization?.startsWith("Bearer ") === true ? authorization.slice(7) : "";
  const admitted = state.sessions.require(identity);
  const expiry = Math.floor(Math.min(Date.now() + 300_000, admitted.expiresAt) / 1000);
  const token = await new SignJWT({}).setProtectedHeader({ alg: "HS256", kid: "fixture-key" })
    .setSubject(scope.actor).setAudience(state.endpoint).setIssuedAt().setExpirationTime(expiry).sign(state.signingKey);
  scope.assertAccess();
  const current = state.sessions.require(identity);
  json(res, { endpoint: state.endpoint, token, actor: scope.actor, target: scope.targetId, expiresAt: current.expiresAt });
}

async function renameRequest(state: AuthorityHttpState, scope: AuthorityCommandScope, req: IncomingMessage, res: ServerResponse) {
  const original = renameInput(await body(req));
  const requestId = original.command.requestId;
  state.attempts.set(requestId, (state.attempts.get(requestId) ?? 0) + 1);
  scope.assertAccess();
  const status = await renameAtAuthority(state.pool, scope, original);
  scope.assertAccess();
  if (status === "committed" && state.loseNextCommit) {
    state.loseNextCommit = false;
    res.destroy(); // The owner transaction committed; the original native request must remain recoverable.
    return;
  }
  json(res, status);
}

async function handleAuthenticated(state: AuthorityHttpState, req: IncomingMessage, res: ServerResponse) {
  const scope = commandScope(state, req);
  if (req.url === "/credentials" && req.method === "GET") { await credentials(state, scope, req, res); return; }
  if (req.url === "/rename" && req.method === "POST") { await renameRequest(state, scope, req, res); return; }
  if (req.url === "/notes/recovery/authority" && req.method === "GET") {
    const result = inspectAuthorityRecovery(state.recovery, scope.actor);
    scope.assertAccess();
    json(res, result);
    return;
  }
  if (req.url === "/notes/recovery/outcome" && req.method === "POST") {
    const original = parseRecordedNoteRename(await body(req));
    scope.assertAccess();
    const result = await resolveAuthorityOutcome(state.pool, scope, original);
    scope.assertAccess();
    json(res, result);
    return;
  }
  res.writeHead(404).end();
}

function failedRequest(req: IncomingMessage, res: ServerResponse, error: unknown): void {
  if (res.destroyed || res.headersSent) { res.destroy(); return; }
  if (error instanceof AuthorityAccessDenied) { res.writeHead(error.status).end(); return; }
  if (error instanceof NotesRecoveryFailure) {
    // Query failures preserve the read-only lookup union. Mutation refusals are
    // never serialized as the terminal business string "denied".
    if (req.url === "/notes/recovery/authority" && error.outcome.kind !== "unknown" && error.outcome.kind !== "unavailable") {
      json(res, { kind: "unavailable", reason: { code: "notes.recovery-contract-unavailable" } });
      return;
    }
    const query = req.url?.startsWith("/notes/recovery/") === true;
    json(res, error.outcome, query && error.outcome.kind !== "held" ? 200 : 409);
    return;
  }
  const syntax = error instanceof SyntaxError;
  json(res, { kind: "unavailable", reason: {
    code: syntax ? "notes.recovery-contract-unavailable" : "notes.recovery-storage-unavailable",
  } }, syntax ? 400 : 500);
}

/** Disposable Notes authority; both profiles use the same HTTP and PG mutation path. */
export async function startAuthority(
  pool: Pool, endpoint: string, signingKey: Uint8Array, options: NotesAuthorityOptions = {},
): Promise<NotesAuthorityTestHandle> {
  const recovery = createAuthorityRecovery(options.recovery);
  if (options.targetId !== undefined && recovery !== null && options.targetId !== recovery.targetId) {
    throw new Error("Authority and recovery must use the same Target");
  }
  const targetId = options.targetId ?? recovery?.targetId ?? legacyNotesTarget;
  await initializeAuthorityReceipts(pool);
  const sessions = createSessions(options.accessGate);
  const state: AuthorityHttpState = {
    pool, endpoint, signingKey, sessions, recovery, targetId,
    attempts: new Map(), loseNextCommit: false,
  };
  const handleRequest: RequestListener = (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    void handleAuthenticated(state, req, res).catch((error: unknown) => { failedRequest(req, res, error); });
  };
  const server = createServer(handleRequest);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") { throw new Error("No HTTP fixture address"); }
  let closing: Promise<void> | undefined;
  return {
    session: sessions.session, otherSession: sessions.otherSession,
    readAccess(identity) {
      const actorId = sessions.require(identity).actor;
      return { actorId, targetId: state.targetId, access: {
        current: () => {
          try { return { kind: "allowed", expiresAt: sessions.require(identity).expiresAt }; }
          catch { return { kind: "denied" }; }
        },
        subscribe: (changed) => sessions.subscribe(identity, changed),
      } };
    },
    attempts: state.attempts, incarnation: recovery?.incarnation ?? null,
    setSessionAccess: (identity, access) => { sessions.setSessionAccess(identity, access); },
    rotateSession: (account) => sessions.rotateSession(account),
    api: `http://127.0.0.1:${address.port}`,
    handleRequest,
    activateFreshTarget: () => { requireAuthorityRecovery(recovery).activateFreshTarget(); },
    collectReceipts: () => collectAuthorityReceipts(pool, requireAuthorityRecovery(recovery)),
    loseNextAcknowledgement: () => { state.loseNextCommit = true; },
    close() {
      sessions.close();
      recovery?.close();
      closing ??= new Promise<void>((resolve, reject) => {
        server.close((error) => { if (error === undefined) { resolve(); } else { reject(error); } });
      });
      return closing;
    },
  };
}
