# D6: bounded Notes outcome recovery after long offline or owner restore

Status: accepted contract-first plan, 2026-11-29. Root and independent review
approved v4 plan `5014b3d6169272ca85ffe495e5f023d80ac15bba`, headless shapes
`03bec74151116c29367c9a0bd480baaf7c420bb7`, and bootstrap delta
`a6fc591b57edc38e5b0404a8edd9f3c8c4b2a6e0`. Source contracts were committed in
`b211f3f915ed80c92c9988a0ec890d19870609cf` before dependent implementation.
The runtime candidate and native/PG/Chromium journeys are implemented in PR #6;
runtime qualification passed at `90c6e6df05e8cc643830d69fca2342d91a777fed`.
Those checks were the pre-delivery observation. D6 subsequently merged as
`9f018769b88613abe9b4a030765f12013db07b77`; its [resulting-main run](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46729466186)
passed, as recorded in [ADR-0003](../decisions/0003-local-authority-and-sdk-engineering.md).
The original contracts and evidence below remain historical; current corrections
belong to [D11](offline-sdk-boundary-completion-plan.md).

Accepted runtime refinement: `NotesScopeRecoveryView.evaluatedAt` is one current
Host-clock sample. The same finite notification observes the minimum of the
retained scope window and actual pending original deadlines from the public
native queue (at most eight). Refreshing a window cannot extend original D;
there is no extra persisted queue, independent clock, polling or retry.

## 1. Recommended outcome and its price

Root selects **A: a conservative TEST recovery profile on the existing Notes
owner and Host** within the accepted TEST boundary. The intended result is
finite command validity, separate receipt
retention, honest original-outcome resolution, and safe preservation of pending
work after an authority restart/restore. Its recovery UX provides authorized
inspection, continued local drafting, export, and finishing an original command
when a trustworthy matching terminal receipt already exists.

It does **not** qualify automatic continuation of unknown effects after restore,
durable continuity detection, a production retention policy, complete projection
rebootstrap, or a production backup product. With no trustworthy receipt or
independent reconciliation, an unknown native FIFO head remains blocked. That
availability cost is deliberate and visible; export does not establish recovery
of the remote effect.

Compatibility has a concrete cost: a previously queued v1/unversioned command
without a retained matching receipt has neither a declared deadline nor a bound
authority incarnation. Enabling A holds that command as unconfirmed. It is **not
a supported automatic upgrade/resume** of that queue, unlike PR5's additive
saved-draft v1 → v2 transition. No migration fabricates the missing facts.

## 2. Authority and existing ownership

Delivered baseline is Sync PR5's normal squash
`1c26fae5b8bd5872e60faf433131d0a479a1068e`, with reviewed source
`5f600c81f8f34f8ac8b68017e5d0455d52c210ad`. The approved artifact tuple above is
retained separately from this administrative source/path update. This plan
extends the existing plan §6 rather than claiming
that PR5 already qualified retention or restore. The companion
[consumer handoff](../integration/consumer-readiness.md) remains the product handoff.

Reviewed Orchestrator source is `88e3d6081055b3d16b0369197729adab2fa2867d`:
[ADR0071][identity], [OD012 direction 16][iam], the
[admitted idempotency contract][admission], and [backup/restore boundary][restore].
The accepted consequences are: original scoped request identity survives
uncertainty; full results and reuse guards have different lifetimes; expired
commands cannot create fresh effects; restore starts with admission closed;
absence in a rolled-back ledger does not prove absence of a prior effect.

| Owner | Minimal change in the existing integration |
| --- | --- |
| Notes command owner | Extend the existing `authority.ts` parser/transaction/receipt lookup and its PG table, with finite validity and same-incarnation admission checks. Add a read-only outcome-resolution route. Reuse the existing rename mutation and atomic receipt/domain transaction. |
| Notes client feature | Preserve the original envelope in existing receipt/admission custody; add typed recovery facts and read-only resolution. Keep draft CAS, newer drafts, explicit conflict resolution and original identity. |
| Notes uploader binding | Use the same public `createPowerSyncUploader` settlement path. A known matching receipt may settle; a held/unknown result throws a typed feature refusal and never reaches native completion. |
| Reference Host | Bind actor/Target, current access, authority profile and cleanup. A known hold fences upload/new admission and disconnects the native connection; NotesClient and SQLite remain open. Explicit resume uses one pass through the existing uploader. No extra retry scheduler. |
| Reference renderer | Extend existing status/actions and one Check original result control. Continue using headless feature APIs. No browser rewrite, new UI toolkit, or new generic client. |
| Sync Foundation package | No new portable protocol, queue, operation type, or recovery manager is needed. The package remains unchanged unless independent real consumer evidence proves a later shared mechanism. |

Notes is a synchronous rename fixture. Its numeric revision and terminal result
are not Work ETags or Operations. Task adoption reuses Work's admitted field-mask
and presence semantics, opaque ETag, exact instant codec, separate server-owned
Operation name, and exact `ResolveCommandOutcome` route. A different ETag does not
prove a later snapshot; no Notes numeric comparison is transferred to Work.

## 3. Three credible choices

Estimates are incremental handwritten reference/source (P) and qualification (T)
LOC, excluding generated code, dependencies, docs, and any product receiver.
Days assume the existing SDK, PG fixture and reviewer are available. Scores are
fitness confidence U, expected reliability within the stated envelope N, and
maintenance complexity C; higher C is worse. These are planning estimates.

| Choice | Practical result and cost | P / T LOC | Days | U / N / C |
| --- | --- | --- | --- | --- |
| A — selected | Finite original-command envelope and retention-aware lookup in the actual Notes owner; conservative restart fence; useful read/draft/export and receipt-only completion. Unknown restored commands remain held. | 650–1,000 / 400–700 | 5–9 | 8 / 8 / 5 |
| B — independent continuity authority | A qualified independent generation/reconciliation mechanism can permit some transparent restart/restore recovery. It requires a real independent failure domain, activation protocol and partial-failure evidence; a second stored epoch alone is insufficient. | 1,500–2,800 / 1,000–1,800 | 12–20 after owner selection | 6 / 8 / 8 |
| C — recovery-only quarantine | Add owner startup fencing plus original-result inspection/export, keep old command formats, and decline unknown legacy replay. Smallest safety improvement, but finite long-offline command/retention behavior remains unqualified. | 250–450 / 200–350 | 2–4 | 8 / 7 / 3 |

A is useful if the accepted next result is safe bounded refusal and recoverable
user input, not transparent restored-authority availability. If automatic unknown
resume is required, A cannot satisfy that by adding a button; B or another
accepted owner reconciliation profile is a prerequisite. Estimate confidence is
6/10 until the real PG snapshot/restore and compatibility journey run.

### Measured implementation cost

The implemented candidate exceeds the initial A estimate. Relative to delivered
main `1c26fae5b8bd5872e60faf433131d0a479a1068e`, the net handwritten TypeScript
increase after independent source review is:

| Owned slice | Physical lines | Nonempty lines |
| --- | ---: | ---: |
| Notes contracts, owner, headless client and reference Host/renderer | 2,324 | 2,145 |
| Native, actual PG restore and browser qualification, including test helpers | 1,515 | 1,441 |
| Separate private release qualification tools | 485 | 450 |

Counts include source contracts and extraction across files, and exclude docs,
SQL/HTML/configuration, generated code and dependencies. Test files and
`*.test-support.ts` belong to the second row. The release tools are a separate
development deliverable and do not enter the Notes runtime or SDK archive.

The estimate understated full semantic receipt validation, one-shot fresh-store
provenance, persistent scope custody, lifecycle/access fencing in both Hosts,
and the real engine restore and rejected-write controls. Review retained these
checks because each protects an exercised failure boundary. The implementation
keeps the native queue, existing feature owners and explicit preparation/close
ports; it adds no shared domain model or independent continuity service. This
measured cost and the availability limitation of held unknown commands remain
part of the acceptance decision. Runtime qualification passed at `90c6e6df`;
see PR #6 for later exact-head and resulting-main evidence.

## 4. Distinct horizons and facts

| Horizon/fact | Rule in A |
| --- | --- |
| Command validity | Each new command captures an absolute finite `validUntil` supplied by the owner profile. It is immutable and part of the semantic fingerprint. Local code never manufactures or extends a queued command's deadline. Receiver time and current policy decide admission, including on a delayed retry. |
| Full owner receipt/result | `resultExpiresAt` bounds future authoritative disclosure of the full result. Expiry is checked on lookup even before collection runs. It does not erase an already durably retained client receipt or prove failure. |
| Compact reuse guard | After full-result expiry the same owner row becomes a compact guard retaining scope/key, canonicalization version, fingerprint and validity/retention metadata. The full result may be removed. This is receipt compaction, not another queue. |
| Guard/tombstone horizon | `reuseDetectionExpiresAt = max(resultExpiresAt, validUntil + maximumClockSkewMs + recoveryGraceMs)` in this TEST profile. Guards cannot be collected earlier. Beyond coverage, absence cannot produce `not-seen`; an expired original command remains invalid. No historical reuse-detection guarantee is made after guard expiry. |
| Local draft | Retained independently from command and result expiry; saving a newer draft never edits the original command. Existing eight-slot/256-code-unit bounds remain. No automatic draft purge is introduced. |
| Local admission/receipt custody | A matching locally durable terminal receipt remains positive historical knowledge even if the owner's lookup horizon ends. Existing mapping/receipt history is not silently erased. This proposal does not claim a total storage bound for that history. |
| Native queue | The only upload queue. It keeps unknown/held commands unchanged. Being blocked, expired, disconnected or absent from a projection never licenses deletion or a replacement request ID. |

### Exact TEST deadline and retention rules

Let `t` be the receiver's checked UTC millisecond clock, `M` the maximum command
validity, `F` the full-result grace, `S` the skew allowance and `H` the recovery
grace. All are safe integers; clocks/instants and grace values are nonnegative,
and `M > 0`. Every addition below is checked for safe-integer overflow; invalid
policy or an unrepresentable result refuses admission before any effect.

The owner advertises advisory `D = t + M`. The client copies that exact `D` into
the newly admitted immutable envelope. Refresh may advertise a later cutoff for
a **distinct new** command. On fresh effect admission the receiver checks the
original supplied `D`, its current incarnation, and `t < D <= t + M`; it neither
replaces `D` with the latest advertised value nor recomputes a retry's deadline.
The current authority policy is fixed for a live incarnation. Receipt lookup and
fingerprint comparison precede fresh-effect eligibility checks.

For this profile, `R = D + F` and `G = max(R, D + S + H)`. Full-result disclosure
is available only while `t < R`, even if GC has not removed the result. At
`t >= R`, a retained matching row yields expired/full-result-unavailable; at
`t >= G`, its guard may be collected and absence cannot yield `not-seen` for that
original envelope. The exact original command cannot create a fresh effect when
`t >= D`, even after guard deletion. A matching terminal receipt can still be
resolved while retained; expiry is not retroactive cancellation of an effect.
Clock skew extends the guard horizon, not command admission. For an absent
same-incarnation command, `not-seen.coverageThrough = G` is an exclusive bound;
it describes a lookup observation, never a reservation against an in-flight
commit. Prior incarnation, closed admission or missing legacy bounds never
receive this absence guarantee.

With `t = 90`, `M = 10`, `F = 10`, `S = 2`, `H = 10`, the formulas produce
`D = 100`, `R = 110`, `G = 112`. These coordinates use one explicitly declared
test clock unit; they are required composition inputs, not product TTL/SLO or
production retention defaults. A command admitted later may use a renewed
window without stopping the whole incarnation at the earlier `D`.

No signature, issuance registry, or extra window cache is required. Advisory
windows are not grants or cryptographic continuity proofs. The semantic
fingerprint includes the exact original deadline and incarnation: changing `D`
under a retained request key conflicts while its result/guard exists. After
guard expiry the profile does not promise detection of deliberate historical
key reuse with a changed semantic envelope. Such a change is not replay of the
exact old command; the client must never manufacture it as recovery. Current
authorization remains an independent receiver check.

Full machine/VM rollback, malicious local storage alteration, concurrent
authorities/split brain, arbitrary in-place DB rollback while the admitted
authority is still serving, and distributed clock guarantees are outside A.
Its restore procedure stops the old authority and starts a fresh process against
an isolated restored store. It does not pretend to detect a full rollback of all
evidence, clocks and process state from within that rolled-back world.

## 5. Concrete minimal contracts and state/actions

The companion [headless source contracts](../../fixtures/powersync-node/notes-recovery.contracts.ts) are the
source authority. They reuse the pure existing RenameIntent/Outcome owner
contracts. Engine-specific bindings live in the separate
[composition contracts](../../fixtures/powersync-node/notes-recovery.composition-contracts.ts).
These are reference feature contracts, not a second schema or Sync package export.

There are two owner queries: `inspectAuthority()` and
`resolveCommandOutcome(original)`. Both are bound to the existing verified
actor/Target and current access. The second accepts the retained original
semantic envelope so the receiver can compare its versioned fingerprint; it
does not accept a new requested effect or caller-selected descriptor. A mismatch
never exposes an unrelated result or creates an effect.

The feature adds `resolveCommandOutcome({ noteId, requestId })`, guarded against
a stale selected submission. Existing read/watch gain separate per-command and
scope recovery facts. It
persists only appropriate lookup facts in existing owner-local receipt custody;
transport/access errors are not stored as business rejection. The two extra
renderer actions are Check original result and Resume original submission. The
existing read/edit/export/close controls continue to follow current access.
`NoteView` gains `scopeRecovery: NotesScopeRecoveryView | null` and
`commandRecovery: NoteRecoveryView | null`; the existing Host state gains
`scopeRecovery`. Null scope identifies the separately named legacy profile, not
an A scope with no pending command. Command recovery is null only when there is
no selected original. Existing read actions/refusal reasons incorporate A's
admission gate for `submitDraft` and `resolveConflict`, without using NotesAccess
denial to disable otherwise permitted read/save/export.

Lookup `unknown` is limited to transport uncertainty; `unavailable` describes
current access, scope, storage or missing contract support; `refused` describes
invalid command metadata, a fingerprint mismatch or stale selection. None is a
terminal business `denied` result.

| Current facts | Visible meaning | Allowed recovery action; forbidden inference |
| --- | --- | --- |
| No admitted command; current access and owner window known | Draft saved locally; submission can use this declared finite window | Submit the chosen draft once. An expired/unknown window allows drafting/export, not invented validity. |
| Cold offline reopen; consistent retained scope/window, no hold, access allowed and local clock before D | Last-known local admission eligibility; current authority has not been verified | Enqueue a chosen new draft within that same window. Preserve its original incarnation/D. Receiver still independently decides fresh-effect admission after reconnect. |
| Original pending; transport unavailable | Outcome unknown | Preserve identity/bytes; continue authorized local editing/export; check later. No fresh ID. |
| Matching durable local terminal receipt | Historical terminal result is already known | Finish native completion through the existing settlement path without creating another effect. Retain newer draft. Do not infer current projection continuity. |
| Matching full owner receipt | Original result known under current authorized lookup | Persist receipt, then complete the original native transaction through the existing uploader. This also works for a positive legacy receipt while admission is closed. |
| `not-seen`, same live incarnation, coverage intact and original still valid | No receipt currently known; another in-flight attempt may still commit | Only the exact original command may follow existing native retry policy; receiver rechecks scope, fingerprint, deadline and admission atomically. Never infer proof of no effect or use a new ID. |
| `not-seen`, but original deadline reached | No current receipt; original may no longer create an effect | Check original result, authorized edit/export/close. An in-flight historical result can remain unknown; no reissue. |
| `expired`, retained guard | Full result is unavailable but prior identity is retained | Hold native head, inspect/export. Not a successful cancellation or proof of failure. |
| `expired`, history no longer covered | Receiver cannot supply historical result/reuse evidence | Same hold. Missing rows are not returned as `not-seen`. Original deadline remains enforced. |
| New incarnation, admission closed, or unqualified legacy absent receipt | Continuity unconfirmed | Hold upload and new admission for this bound recovery scope; authorized cached read/draft/export and close remain. No automatic new Target or new ID. |
| Current access unavailable | Protected content is unavailable | No protected read/export/new admission. Existing refresh and explicit discard-unsaved-and-close behavior remain; saved bytes/queue are retained. |

### Profile selection, awaited hydration and connection UX

Keep the legacy `createNotesClient` synchronous. Profile A adds one Notes-owned
async preparation step, implemented alongside the existing feature/adapter, not
a new module tree. Its inputs bind the already owned database, verified immutable
scope, existing access, owner queries and Host clock. Preparation reads local
scope custody before exposing a usable snapshot; it requires no network request
on cold offline open. Missing/corrupt/unreadable custody yields the appropriate
typed held snapshot, not an empty successful state or automatic new bootstrap.
The same prepared instance is supplied to both the client and connector.

These are planned **composition-only** signatures; PowerSync types do not enter
the companion headless contracts:

```ts
interface NotesRecoveryClock {
  readonly now: () => NoteRecoveryInstant;
  readonly scheduleAt: (deadline: NoteRecoveryInstant, changed: () => void) => () => void;
}

interface PreparedNotesRecovery extends NotesRecoveryScope, NotesOutcomeRecovery {
  readonly refreshAuthority: () => Promise<NoteAuthorityRead>;
  readonly uploadOptions: (pass: {
    readonly submitOriginal: (original: RecordedNoteRename) => Promise<Outcome>;
    readonly selection?: NoteRecoverySelection;
    readonly assertCurrent: () => void;
  }) => PowerSyncUploadOptions<RecordedNoteRename, NoteRetainedOutcome>;
  readonly close: () => Promise<void>;
}

declare function prepareNotesRecovery(
  database: CommonPowerSyncDatabase,
  options: {
    readonly binding: { readonly targetId: string; readonly actorId: string };
    readonly access: NotesAccess;
    readonly authority: NotesAuthorityRecovery;
    readonly clock: NotesRecoveryClock;
    readonly storeOrigin?: NotesRecoveryStoreOrigin; // default: existing-store
  },
): Promise<PreparedNotesRecovery>;

// A overload; the legacy string-session three-argument form remains unchanged.
declare function connector(
  api: string,
  currentSession: () => string | undefined,
  onAccessDenied: () => void,
  pass: {
    readonly prepared: PreparedNotesRecovery;
    readonly selection?: NoteRecoverySelection;
    readonly assertCurrent: () => void;
  },
): PowerSyncBackendConnector;
```

The A connector overload takes this fourth pass argument and current-session
accessor; its legacy three-argument call remains supported. It uses the prepared
upload options with the same public SDK uploader and existing rename transport.
Selection and generation/access guard belong to that immutable pass closure,
never mutable global selection in the prepared context. Positive native
completion still requires the fully bound retained receipt; a string ACK alone
cannot invent missing scope/retention metadata. The feature projection of the
prepared value is only `NotesRecoveryFeature` (scope snapshot/subscription plus
the read-only selected-command resolver), with no engine types.

```ts
await database.init(); // Host-owned browser/native database, as today
const recovery = await prepareNotesRecovery(database, { binding, access, authority, clock });
const notes = createNotesClient(database, access, { version, recovery });
const backend = connector(api, currentSession, onAccessDenied, {
  prepared: recovery, assertCurrent,
}); // Explicit one-head resume additionally captures selection in this pass.
const stopScope = recovery.subscribe(notifyHostState); // existing Host.subscribe route
// Publish this ready scope now. No native connection was started by preparation.
```

The Host is the single lifecycle owner in both browser and native composition.
It seals new Host work, fences existing Notes writes and active uploader/resume
work, then closes Notes/recovery subscriptions and the owned database using the
existing cleanup/retry discipline. `recovery.close()` stops its callbacks and
owned expiry registrations and waits for its outstanding storage work; it never
closes borrowed NotesAccess/database or drains the queue. `stopScope` and the
Host's access/clock resources are released by that Host. A native test/application
uses the same preparation and awaits its explicit uploader pass before final
cleanup; there is no browser-only recovery implementation.

`NotesRecoveryScope.current()` rechecks current deadline/access facts, and its
subscription notifies existing Host subscribers and Notes watches after hydrate,
durable hold/window changes and expiry. New subscribers receive an initial
snapshot; an update remains observable without a selected note or queue head.
The Host provides the finite `scheduleAt` notification and cancellation, using
the **same clock as its NotesAccess**; A cannot silently use a separate Date.now
beside `createBrowserAccess`'s controlled clock. One active deadline notification
is rescheduled when the window changes and disposed on close. It is not polling,
an upload retry scheduler or an extra queue. Capability checks repeat at action
time; a delayed UI notification never extends admission past D.

The existing Connect control stays usable in a held scope, labelled Refresh
access / check owner. Its typed `connect()` result is `started` or
`recovery-only`, with separate typed failures. It waits for disconnect/ownership
fences, refreshes current access and invokes `recovery.refreshAuthority()`; only
an eligible non-held scope may call native `database.connect(backend)`. A held
scope performs no upload **or replication**. `started` means a connection request,
not actual connection success: connected status still comes from the engine.
Refreshing credentials or receiving a new incarnation cannot clear a sticky
hold. Manual Check original result and Resume capture noteId/requestId, never
call save/autosave and do not replace a newer dirty/stale editor buffer. The
existing Submission output shows the original submitted title so Resume D1 is
visibly distinct from unsaved D2; no new control is required.

A fully bound local terminal receipt can finish its original native head after
cold offline reopen under permitted cached NotesAccess, even though no bearer
survived restart. The local receipt branch runs before any network/credential
requirement. No dummy session or implicit login is used. An absent session makes
only required network lookup/submission unavailable (`notes.credentials-unavailable`);
it does not revoke the still-valid cached access or forbid local receipt-only
completion. The same pass-local access/generation checks apply to this branch.

The HTTP owner-query adapter uses the existing captured-generation
`onAccessDenied`/`revokeScope` path for 401/403 from **both** inspect and resolve:
invalidate that account's cached lease and current NotesAccess before exposing
the unavailable result. Merely returning an access error while leaving the
cached lease readable is insufficient. Transport uncertainty does not revoke
access; a continuity hold is separate from authentication revocation.

### Initial scope establishment for a physically new local store

Ordinary `prepareNotesRecovery` and every reopen default to existing custody
only. Missing/corrupt custody in an existing store stays held. A current open
owner observation alone cannot recreate that row or rebind an established
origin/hold.

The sole exception is initial establishment during a qualified, explicit fresh
local-store creation. Composition supplies a one-shot, nonserializable
`created-for-this-open` provenance bound to that exact database, fixed
Target/actor and first-open Host generation. It is minted by the creation path,
not from SQL emptiness, missing localStorage, a URL/build flag or a caller's
assertion that an existing filename is new. No second persisted marker, registry
or public ForceResume action is added.

The additional composition-only input is:

```ts
type NotesRecoveryStoreOrigin =
  | { readonly kind: "existing-store" }
  | {
    readonly kind: "created-for-this-open";
    /** Consumes this first-open provenance before awaiting; returns its live fence. */
    readonly beginEstablishment: (
      database: CommonPowerSyncDatabase,
      binding: { readonly targetId: string; readonly actorId: string },
    ) => () => void;
  };
// prepareNotesRecovery options gains:
// readonly storeOrigin?: NotesRecoveryStoreOrigin; // omitted = existing-store
```

The creator's closure checks exact database/binding ownership and consumes its
one permitted attempt before any await. Its returned fence checks the captured
first-open generation again after owner lookup and before the SQL transaction.
The created branch requires current allowed access and a freshly verified
`inspectAuthority` result for that exact Target/actor with admission open. It
then INSERTs the single existing scope-custody row with the validated incarnation,
window and checked instant, atomically, and only publishes an eligible prepared
context after that commit. It never UPSERTs, replaces or clears an existing row.
Closed/mismatched/unavailable authority, access expiry, stale generation or a
failed insert leaves the store held; the provenance remains consumed, including
on failure. A subsequent normal hydration cannot repeat bootstrap. A later
explicit fresh setup must create another genuinely new local store, without
silently switching Target or interpreting this as recovery of an old effect.

| Qualified TEST creation path | First establishment and later reopening |
| --- | --- |
| Native | The creation helper itself owns a newly allocated `mkdtemp` directory and the first fixed-basename SQLite open inside it. It returns the exact database plus the one-shot closure above. Existing `openClient(filename)`, which can create or open, never supplies this provenance. Reopening that exact filename uses only existing custody. |
| Browser | The harness itself allocates a unique empty persistent-profile directory, launches its first Chromium context and owns the first origin/store open. It supplies the first-open closure only to that initial Host composition, bound to its database/account/Target/generation. The harness does not reinject it on page reload, PWA update, context relaunch, account reopening or ordinary `open/openCached`. Restarting that same profile takes the existing-only path. This qualifies the admitted single-Host Chromium TEST profile; it is not a production browser-install detector. |

Both paths keep the requested Target fixed. The existing receiver's explicit
fresh-Target activation remains a separate step; client provenance cannot open
owner admission. Browser qualification relies on the actual new profile creation,
not private SimpleOpfsVFS directory layout or inspection of engine tables.

Add three focused controls to the existing connected journey: first current
open-owner setup successfully persists custody and supports normal/cold reopen;
a repeated/failed first-open attempt cannot insert again; and removing or
corrupting custody in an already existing store, including after a page reload,
remains held despite an open owner response. All ordinary restore/receipt-only
completion controls still preserve the existing sticky hold.


### Exact receipt binding and the one resume owner

Before local receipt-only completion, compare the retained receiver descriptor,
Target, actor, request ID, supported original format/canonicalization and every
semantic field against the selected original native command: note ID, expected
revision, title, and for bounded-v2 the exact incarnation and deadline. Validate
the result shape and the Notes-specific committed revision law as well. The
receipt contract therefore retains `original`, not just request ID/status.
Current access is checked before protected lookup/disclosure and again before
publishing an asynchronous result. Missing or mismatched binding cannot complete
the queue. It requires an authorized matching owner lookup or remains held; the
implementation must not manufacture receipt provenance from the current head.
The supported unversioned/v1 native encodings share the explicitly retained
legacy semantic canonicalizer; native bytes are never rewritten to normalize it.

`host.resumeOriginalSubmission({ noteId, requestId })` is the concrete renderer
action. `NotesClient.resolveCommandOutcome(...)` is read-only with respect to
upload and never calls it. The existing Host owns exactly one upload path: its
`connector.uploadData(database)`, built using the existing public
`createPowerSyncConnector` / `createPowerSyncUploader` settlement mechanism.
Explicit resume invokes that path **once**, while native background upload is
disconnected; it does not contain a retry/drain loop or call `complete` directly.

The Host captures the open scope and credential/upload generation, refuses a
concurrent resume, waits for the previous disconnect and any active upload to
finish, then rechecks access, ownership and the selected native FIFO head. The
same selected-head/envelope check runs inside the uploader's decode/submit path
so a stale renderer selection cannot consume another head. Generation and access
checks repeat after awaits and before effect submission or result disclosure.
Close/refresh waits for the active owned pass before releasing its database.
A hold discovered inside upload records the fence and schedules disconnect
without awaiting its own shutdown; a later explicit resume awaits that promise.

Under closed admission, this single pass may finish only a fully matching local
or resolved terminal receipt. An absent/expired/unconfirmed result makes it stop
without completion. On an eligible live-incarnation `not-seen`, it may submit
only the unchanged original command; the receiver repeats eligibility checks.
The result distinguishes `completed`, `held`, `unknown`, `unavailable`, and
`refused`. Completion describes only that original native head; it does not
reopen admission, reconnect background upload or qualify projection continuity.

An action is a current capability, not an enduring token. Checks repeat after
awaits and at receiver mutation. A `not-seen` response cannot reserve absence.
For an eligible exact retry the existing receipt uniqueness/transaction makes
concurrent attempts safe. Host cancellation stops waiting, not an admitted effect.

### Restore and practical owner recovery

Every A authority start generates a fresh process incarnation outside the SQL
snapshot and starts with mutation/dispatch admission closed. The disposable
fresh-Target test setup may explicitly activate its newly provisioned Target
after validating schema and bootstrap. It must not infer freshness from empty
tables or automatically repeat this activation on restart. There is no public
ForceResume, MarkNotSeen, ForgetPending or RestoreReceipt endpoint.

A restart of the same Target remains closed. A fresh process nonce only fences
stale commands; it is not proof of continuity. Positive matching receipts may be
read, but missing history cannot reopen mutation admission. Cached projections
remain visibly historical/unconfirmed. The existing numeric observation rule is
not applied across incarnations or an unconfirmed restore.

Scope continuity is independent of any selected note, receipt or queue head.
Use one Notes-owned local-only scope row in the same SQLite database, containing
the bound Target/actor, its qualified origin incarnation, last verified window
and checked instant, and a sticky continuity hold. This is a feature recovery
fact, not a second queue, global metadata manager or authority. Persist the hold
before acknowledging recovery progress or completing a receipt-only head.
Missing/corrupt data or a failed write fails closed. A request-view change, empty
FIFO, successful receipt-only completion, credential refresh, Host close or
offline reopen never clears the hold.

If writing a newly known hold fails, the existing context retains that unfinished
write as owned persistence debt. Graceful close seals work and must persist the
hold before reporting success. A failed attempt leaves the Host database and
scope owned and exposes the existing explicit close retry; successful disposers
are not run again. Restoring writable storage allows that retry, including after
access has been sealed. There is no background retry or second durable registry.
This graceful-close guarantee cannot preserve a new fact through a forced process
loss when every durable write of that fact was rejected.

On cold offline reopen, a consistent row with no hold and a still-valid retained
window may restore **last-known local admission eligibility**, provided current
cached access permits it. The original incarnation/D remain unchanged; this does
not prove the authority is currently continuous, alive or admitting. The
receiver still checks those facts before any fresh effect, just as when a live
client loses its network before an unknown server restart. No new window is
invented while offline. Missing/corrupt/expired custody or a sticky hold prevents
new admission while authorized draft/read/export remains available. The view
distinguishes a verified-current observation from this last-known basis; the
former is true at its checked instant, not an enduring promise.

A held scope keeps NotesClient and SQLite open, with projection continuity
unconfirmed for every note, including notes with no pending submission. A
non-held offline projection is identified only with its last qualified
incarnation, not declared current. The original incarnation/sticky hold cannot
be rebound to a new owner incarnation by ordinary inspection; that requires the
independently qualified recovery/bootstrap route which A does not provide.

For an unresolved head, the practical owner route is: preserve the old store and
original identity, obtain independent authoritative receipt/effect evidence,
then use the selected product recovery/activation contract. A does not implement
that independent authority. If it cannot be obtained, the operator may separately
provision and authorize a new Target; the user can export readable content and
deliberately start a fresh draft there. That is not automatic command replay or
recovery of the unknown effect. A implements export, not an authority-bearing
import or automatic cross-Target continuation. Merely reopening the same server
or refreshing credentials cannot unblock unknown history.

## 6. Existing owner/Host seam and compatibility

Keep the existing Notes owner, PostgreSQL transaction and `/rename` operation.
Add the profile/eligibility inputs and read-only resolution route to that owner;
do not build another toy owner that only the new test calls. Reuse the existing
string terminal Outcome acknowledgement where possible; metadata resolution is
the owner query. Known holds use a typed feature response distinct from terminal
`denied`, and the recovery-aware adapter throws before receipt completion.

New native command format 2 adds nullable schema columns for the original
incarnation and finite validity. A newly admitted command writes both fields
atomically with its stable request/draft mapping. Its wire representation adds a
`recovery` record to the existing four-field intent. The server derives the same
Notes semantic descriptor; canonicalization version 2 includes all effect and
eligibility fields. The legacy canonicalizer remains available for its retained
receipts; existing fingerprints are never recomputed with a new algorithm.

| Existing data | Behavior when A is selected |
| --- | --- |
| Saved draft v1 or v2 | Preserve existing readable format/migration and draft CAS. Draft format and native command format are independent. A fresh submission needs a current owner window. |
| Native v1 or original unversioned command | Preserve raw bytes and original request ID. No backfilled deadline/incarnation. A positive matching locally durable or owner-retained terminal receipt may finish it; otherwise legacy-unqualified/unconfirmed and FIFO held. |
| Bounded-v2 pending command | Preserve its original metadata through reopen. Same live incarnation + valid deadline + intact coverage permits only original retry. New incarnation never silently rebinds it. |
| Known future native/saved format | Keep existing safe refusal/readable-recovery behavior; do not drop FIFO head or reinterpret fields. |
| Existing local terminal receipt | Keep historical knowledge and the newer draft. Fast completion requires verifiable full original/scope binding; a legacy row lacking that evidence needs owner resolution, not invented provenance. Owner result GC cannot rewrite known history as failed or never-seen. Projection observation still requires current continuity. |

The original PR5 profile remains separately named in qualification: it has no
retention/restore guarantee. A is an explicit composition of the same owner/Host,
never a fallback chosen after a network error. A client requiring A must fail
closed if profile/resolution support is absent; it cannot downgrade to legacy
submission. Old-client and legacy-queue refusal is documented and tested rather
than presented as transparent compatibility. No production policy is selected
by exposing these TEST constructors.

The uploader first recognizes an exactly bound locally retained terminal receipt,
or resolves with the owner. A full matching result can finish without mutation,
before legacy or closed-admission refusal.
An eligible `not-seen` result permits the original `/rename` attempt; any hold
preserves the head. The receiver independently enforces current scope, profile,
deadline, fingerprint and atomic receipt/effect even if a caller bypasses the
client preflight. A refreshed window never licenses the client to change an old
request's envelope; retained fingerprints enforce that rule on the receiver.
Known holds fence upload/new admission and disconnect the existing connection,
without calling NotesClient.close or closing SQLite. Manual inspection is
read-only, not another retry loop. An explicit resume remains one owned pass;
any return to ordinary background connection uses the existing connect action
only when scope-wide admission is independently open.

## 7. One strong real falsifying journey

Run through the existing Notes HTTP/PG authority and real PowerSync SQLite queue,
using the existing isolated service fixture's pinned PG engine/tools. Use real
engine-supported `pg_dump`/`pg_restore` into a fresh disposable database, not
handwritten row copying. The normal Notes mutation and resolver code must be the
same path used by the reference integration. Keep a separate test observer of the
original committed PG state; it is an oracle, never an input trusted by the app.

1. Provision a fresh disposable Target and start the actual Notes authority A.
   Activate only this known fresh TEST bootstrap. Set clock 90 and policy
   M=10/F=10/S=2/H=10, deriving D=100/R=110/G=112. Capture an engine snapshot
   before the command. Obtain the owner window, durably save/admit D1 as Q, and
   save newer D2. Before the first send, a covered same-incarnation lookup may
   report `not-seen`; Q remains the only identity.
2. The real PG transaction accepts Q at time 90 and deliberately loses its ACK.
   Assert the authoritative note/receipt committed exactly once while the
   client's original native bytes remain pending. No local terminal receipt is
   fabricated from the test oracle; D2 survives.
3. Advance only the declared clock. At exactly 110, **before GC**, full-result
   lookup already reports expired while the physical result row still exists.
   Apply compaction at 111 and assert the retained-guard outcome. Retry Q with
   only D changed to a renewed valid cutoff: it conflicts with the retained
   fingerprint and makes no effect. At exactly 112 the guard becomes eligible
   for collection; at 113 collect it and require expired/history-uncovered,
   never `not-seen`. Directly replay the exact original Q after GC: its unchanged
   D=100 still forbids a new effect. Keep its original native bytes pending.
   In a separate unblocked client path in this same live incarnation, obtain a
   renewed window and accept a distinct new request, proving this is not a
   one-window application shutdown. Include checked overflow/invalid policy
   refusal and exact D/R/G equality assertions at the boundary.
4. Stop the original authority/pool. Restore the pre-Q engine artifact into an
   isolated PG database and start the same owner implementation as authority B
   for the same bound Target, with a fresh incarnation and admission closed.
   Use a test clock again before Q's old deadline, so expiry alone cannot make
   the safety assertion pass. The restored ledger lacks Q and the note is back
   at its pre-Q revision; neither fact is interpreted as no historical effect.
5. Reconnect/resolve through the real Notes recovery-aware uploader. Expect
   continuity-unconfirmed, zero new mutation in B, original request/bytes still
   pending, and D2 retained. A direct attempt to bypass client preflight is also
   refused by the same receiver. Authorized save of D3 and content export work;
   send/resume stays disabled. Revoking current access removes protected
   recovery disclosure/export, while close still works.
6. Companion controls in the same integration prove a fully bound local terminal
   receipt can finish a pending queue without resubmission, a retained positive
   owner receipt can be resolved under closed admission, and an absent legacy
   command remains held. A receipt with the same request ID but a changed scope,
   original field or format cannot complete it. A read-only resolve does not
   upload. Concurrent resume/stale selected-head/generation changes do not send
   or complete a different head, and pending disconnect must finish before the
   one explicit uploader pass starts.
7. After receipt-only completion under a continuity hold, assert FIFO empty, then
   close and reopen offline. The persisted scope remains held, new send stays
   forbidden and all cached projections stay unconfirmed, including a note with
   no submission. Authorized draft/save/export still work. This protects scope
   safety from accidentally depending on a per-request view or a nonempty queue.
   A separate positive control closes/reopens offline before D with a consistent
   unheld scope/window and valid cached access: local admission succeeds under
   that unchanged last-known window, then reconnect uses the same receiver
   checks. Missing/corrupt/expired scope custody refuses admission without
   disabling permitted draft/export.
8. Existing Host/browser controls verify held Connect updates authorized recovery
   facts without starting upload or replication, and actual connection status is
   never inferred from `started`. Empty-FIFO/no-selected-note scope listeners
   receive hold and D-expiry notifications. Check/Resume retain a newer dirty
   editor unchanged. A 401/403 from each owner-query route invalidates only the
   captured account/generation lease and blocks protected read/export; a transport
   failure alone leaves the current access policy intact.
   Cold reopen with no bearer but a fully bound local terminal receipt completes
   only that selected head under valid cached access, with zero network calls;
   another head needing network remains unavailable/pending. A stale pass cannot
   use another pass's selection or survive its captured generation's invalidation.

This proves the owner command/receipt restore boundary and native queue custody.
It does not prove logical replication slot recovery, rebootstrap of a restored
PowerSync service, full product/VM backup, or production IAM restore. Keep old
projection data marked unconfirmed rather than asserting convergence from this
journey. A small extension of the existing browser journey checks the same held
state/action rendering; do not rewrite the browser or second domain.

The SQLite-only alternative would cost roughly 150–250 fewer fixture lines and
1–2 days, but would need a new owner adapter and would not prove the actual PG
receiver. Prefer the existing PG route. If the native engine backup tooling
cannot be exercised, report that exact evidence gap rather than substituting a
SQLite result under the same claim.

## 8. Delivery and acceptance before claiming the increment

1. Completed: root and independent review accepted this bounded result,
   compatibility cost, contract shapes, bootstrap delta and falsifier. Later
   material changes require the same review.
2. Source contracts are materialized before dependent implementation. Keep
   source as authority and update the integration record during implementation.
3. Implement only the existing owner/Host seams, data-compatible columns,
   headless recovery facts and small renderer extension. No production policy,
   provider selection, generic backup orchestration or hidden queue.
4. Passed at `90c6e6df`: strict Stack/Foundation/source gates, native tests,
   real PG restore, service/browser journeys and exact installed-artifact
   qualification, including old-format hold and current-format replay/receipt-only
   recovery. Requalify any later review fix before delivery.
5. Record measured source/fixture cost and exact artifact/engine evidence. Normal
   review, PR delivery and resulting-main checks follow the existing workflow.
   Update plan §6 to show this precise qualified slice while leaving independent
   continuity, product retention/backup, production adoption and projection
   rebootstrap as distinct outstanding outcomes.

[identity]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/decisions/0071-separate-request-id-and-routed-operation-identity.md
[iam]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/open-decisions/OD-012-identity-authorization-tenant-isolation.md
[admission]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/contracts/desktop-runtime-migration-admission-v1.md
[restore]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/architecture/persistence-boundary.md
