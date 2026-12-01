import type { BrowserAccount, BrowserIssue } from "./browser-contracts.ts";

export const rememberedAccount = "sync-reference-last-account";
export const actorOf = (account: BrowserAccount) => account === "owner" ? "fixture-owner" : "fixture-other";
const leaseKey = (account: BrowserAccount) => "sync-reference-lease-" + account;
export const noteKey = (account: BrowserAccount) => "sync-reference-note-" + account;

export interface CachedLease {
  readonly actor: "fixture-owner" | "fixture-other";
  readonly target: string;
  readonly expiresAt: number;
}

export class BrowserFailure extends Error {
  readonly code: BrowserIssue;
  constructor(code: BrowserIssue) { super(code); this.code = code; }
}

export function parseLease(value: unknown, account: BrowserAccount, target: string): CachedLease {
  const actor = actorOf(account);
  if (typeof value !== "object" || value === null || !("actor" in value) ||
      !("target" in value) || !("expiresAt" in value) || value.actor !== actor ||
      value.target !== target || typeof value.expiresAt !== "number" ||
      !Number.isSafeInteger(value.expiresAt) || value.expiresAt < 0) {
    throw new BrowserFailure("browser.scope-mismatch");
  }
  return { actor, target, expiresAt: value.expiresAt };
}

export function cachedLease(account: BrowserAccount, target: string): CachedLease {
  let raw: string | null;
  try { raw = localStorage.getItem(leaseKey(account)); }
  catch { throw new BrowserFailure("browser.cached-scope-unavailable"); }
  if (raw === null) { throw new BrowserFailure("browser.cached-scope-unavailable"); }
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new BrowserFailure("browser.cached-scope-unavailable"); }
  return parseLease(value, account, target);
}

export async function fetchCredentials(account: BrowserAccount, session: string, target: string) {
  let response: Response;
  try {
    response = await fetch("/credentials", { headers: { Authorization: "Bearer " + session }, cache: "no-store" });
  } catch { throw new BrowserFailure("browser.credentials-unavailable"); }
  if (response.status === 401 || response.status === 403) { throw new BrowserFailure("browser.access-denied"); }
  if (!response.ok) { throw new BrowserFailure("browser.credentials-unavailable"); }
  let result: unknown;
  try { result = await response.json(); } catch { throw new BrowserFailure("browser.credentials-unavailable"); }
  const lease = parseLease(result, account, target);
  if (typeof result !== "object" || result === null || !("endpoint" in result) || !("token" in result) ||
      typeof result.endpoint !== "string" || typeof result.token !== "string" || result.token.length === 0) {
    throw new BrowserFailure("browser.credentials-unavailable");
  }
  return { lease, credentials: { endpoint: result.endpoint, token: result.token } };
}

export function rememberLease(account: BrowserAccount, lease: CachedLease) {
  // Only validated, non-secret scope/expiry survives. Bearers stay in memory.
  localStorage.setItem(leaseKey(account), JSON.stringify(lease));
  localStorage.setItem(rememberedAccount, account);
}

export function invalidateLease(account: BrowserAccount, target: string) {
  // Failed opening must not select another last-opened account.
  localStorage.setItem(leaseKey(account), JSON.stringify({ actor: actorOf(account), target, expiresAt: 0 }));
}
