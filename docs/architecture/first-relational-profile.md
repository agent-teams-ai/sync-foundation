# First relational profile — implementation and ownership

Status: implementation reference for the owner-authorized P1/P2 of the
[initial plan](../plans/initial-implementation-plan.md). The selected SDK and
fixtures are implemented in the current PR; the [qualification guide](../integration/qualification.md)
records their exact scope and required native/admission evidence.
Keep one small end-to-end capability and use actual upstream mechanisms.
Do not create a new service framework, synchronization protocol, universal
schema, or a package per row of this document.

## 1. Components and integration boundary

| Component | Responsibility / owner | First materialized work |
| --- | --- | --- |
| Product domain + application | Business data, commands, invariant checks, revision, receipt and authorization semantics | Fixture note/template features only; own native DB transaction |
| Product projection | Authorized minimal versioned query rows, lifecycle/deletion/visibility | One workspace-scoped projection, owner SQL/migration |
| Product API | Verify current credentials/authority, validate command, call owner use case, return outcome | One narrow write endpoint + credential endpoint; existing protocol where available |
| Portable library contract | Shared meaningful outcome, scope, status and lifecycle shapes | Only types and mechanical functions used by the first two hosts |
| Client integration | Admit an allowed intent, persist local optimistic state, expose status/query | Thin facade using selected SDK's native storage and watch; no second queue |
| Server integration | Translate admitted intent to owner callback, preserve terminal/unknown distinction | Small reusable adapter/helper only if both fixtures need it |
| PowerSync connector | SDK-native `fetchCredentials`, `uploadData`, transaction and completion | Use public JS SDK, one uploader and one retry owner |
| Host resources | Database, sync service, native client storage, connection, credential generation | Explicit acquisition/borrow/release; GM Resources where applicable |
| Composition | Actual selected feature group and Host entries | GM CMS, direct construction alternative, independent closure |
| Optional LMU adapter | Existing qualified operation over a compatible finite implementation | Retain shared queue/store; no second update engine or public plugin SPI |
| Test support | Shared behavioral laws, independently authored expected observations | Existing native runner, two actual Hosts, no production import |

Consumer feature defines a small query/command port in its own application.
Infrastructure implements it using the library's curated API and maps its
results into consumer-owned models. Plain construction must work without
organization runtime, and optional GM integration offers the same typed
behavior; product GM Host owns composition. Upstream SDK types may be exposed
by an explicitly selected adapter entry to advanced infrastructure consumers,
not ordinary domain imports. Do not wrap the whole SQL SDK to hide useful
native functions. No new framework or router DSL.

Initial export decision is made from actual installed dependency closure:
one minimal portable package and an isolated PowerSync adapter boundary if
SDK dependencies cannot be excluded from root install/import/declarations.
Use narrow server and client entries, not a universal get-all-services object.
Web and Node must not pull each other's native bindings. GM adapter/peer
identity and testing entry are separate when present. See
[SDK design and onboarding](../integration/sdk-design.md).

## 2. Selected candidate fixture and contracts

P1 note: a stable opaque note ID, workspace scope, title (bounded text),
owner revision, explicit delete and source version. P2 template metadata
uses different record, command and Host wiring, same receipt/intent laws.
No reusable business model is shared between fixtures.

- Define fixture command create/rename/delete, expected revision where
  applicable, stable operation identity generated/persisted before send and
  owner-defined versioned normalized fingerprint. On the initial spike allow
  one pending mutation per resource, with unrelated notes still editable.
  Editing an already-pending draft may retain a separate local draft but must
  not mutate an admitted immutable command or silently discard the newer text.
  Multi-command chains, ordering/dependencies and sophisticated rebase UX are
  out of the first slice.
- Server identifies scope and principal from verified credentials and owner
  state. Scope selector is untrusted. Receipt key follows the actual owner
  command/authority rule. Reuse existing product IDs and receipts. Current
  [Orchestrator ADR-0071](https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/main/docs/decisions/0071-separate-request-id-and-routed-operation-identity.md)
  supersedes ADR-0061, which superseded ADR-0018: canonical scope + server-owned
  command descriptor + caller requestId deduplicates, while a server-generated
  opaque Operation name identifies accepted durable work. Pending-request and
  accepted-Operation handles are separate; clients never derive or parse the
  Operation name. The fixture needs no new long-running Operation service.
  Do not impose its simpler receipt key on other products.
- Distinguish accepted, conflict, terminal denial, unsupported version,
  retryable pre-commit failure and unknown outcome. Do not derive terminal
  state merely from HTTP status or transport errors. A conflict preserves
  authorized proposed input and actual current revision (if permitted).
  Retry/rebase after conflict is a new intentional command, not changed
  payload on an old ID.
- Use a single fixture Postgres transaction for the applicable current
  permission precondition, mutation and durable receipt; use owner-supported
  locking/CAS and isolation. If authority is a different service, its
  accepted freshness/fence contract must be satisfied, not a pretend
  cross-service SQL transaction. No outbox added where no distinct
  post-commit effect needs one. Same ID/different normalized fingerprint
  rejects. Unknown outcome is reconciled through same-ID submission or
  original authorized receipt, never a fresh ID.
- Projection should initially be an allowlisted publication-eligible
  relation. Use direct owned table if its precise fields and security scope
  are suitable; otherwise one owner-maintained read projection with explicit
  lag/transaction semantics. Avoid a duplicate mutable write model.
  Sync service reads with minimum required replication role/publication;
  app receiver alone validates and performs mutations.

## 3. PowerSync integration sequence

Current public source observations (verify exact candidate versions in P1):
[CommonPowerSyncDatabase](https://powersync-ja.github.io/powersync-js/common/interfaces/CommonPowerSyncDatabase),
[connector contract](https://github.com/powersync-ja/powersync-js/blob/main/packages/common/src/client/connection/PowerSyncBackendConnector.ts),
[write checkpoints](https://powersync.com/blog/checkpoint-requests-client-synced-now),
[common SDK checkpoint mode](https://powersync-ja.github.io/powersync-js/common/globals)
and [Sync Stream usage](https://github.com/powersync-ja/agent-skills/blob/main/skills/powersync/references/sdks/powersync-js.md).
The current SDK docs describe legacy checkpoint mode as stable default and
request mode as alpha; use supported stable mechanism first. No alpha
checkpoint dependency merely to improve a demo.

### P1a — real direct feature

1. Bootstrap actual FMS/CMS/Stack/quality profile under BOOTSTRAP. Choose
   exact current compatible dependencies and provision disposable Postgres.
   Implement one fixture command/query and native receipt transaction;
   test direct local execution with WAN denied, without sync service.
2. Create a narrow authorized projection and an owning API adapter.
   No new generic service or Identity dependency. Fixture uses deterministic
   scoped TEST credential policy with real verification and a revocation
   change. Real product substitutes its actual authority adapter.

### P1b — real engine, no invented queue

3. Pin Open Edition service image digest and selected source storage/SDK.
   Verify supported Postgres version, logical replication/publication,
   replication role, service storage and licensing. Run actual service;
   configure explicit stream/scope rather than replicating entire database.
   Bind verified subject and membership to server-side filtering; arbitrary
   stream arguments never grant membership. Inspect actual received local
   rows for a second principal, not only a filtered UI.
4. On Chromium explicitly select a durable SDK-supported storage mode.
   Refuse or advertise online-only when durable storage unavailable.
   Browser reload is part of the test, not a simulated in-memory offline
   transition. Service worker/app-shell offline startup is a product target;
   the fixture only claims the actual loaded/reloaded tested path.
5. Implement a bounded adapter that creates one uploadable intent per
   transaction. Use one actual native queue, not a second custom outbox.
   Candidate: dedicated uploadable intent row with operation identity and
   opaque versioned owner payload, plus a recoverable local overlay/receipt
   representation; confirm PowerSync supports the selected row/table schema
   and persistence across checkpoint, resnapshot and SDK upgrade. Never
   assume a local-only table uploads. Store the sole copy of a user draft
   durably; a cache reset must not silently destroy it.
6. Connector asks `getNextCrudTransaction()` for the oldest full transaction
   and validates its allowed intent shape. Do not use `getCrudBatch()` to
   infer an atomic owner transaction (it may split transactions). First
   profile one operation/transaction avoids partial batch settlement. Call
   actual owner API with the stable ID and verified current credentials.
   Reject arbitrary projection CRUD. Transient/unknown retains the original
   queue item, respects bounded retry/backoff and resumes; an unreconciled
   FIFO head may delay subsequent work and must be visible. Never claim
   bypass of uncertain work without a qualified independent queue model.
7. Before calling `complete()`, durably record terminal outcome and any
   recoverable pending content (subject to retention/erasure). If these
   and SDK completion cannot commit atomically, prove idempotent ordered
   recovery: persist terminal, complete original entry; crash between steps
   may retry same ID or read back its receipt. Recheck account/Target fence
   before writing result or removing queue item. Do not settle from a
   stale-generation callback or from an outcome that might still commit.
   A known rejected/conflicting intent must not poison later independent
   transactions; report actual queue/blocked-head status for uncertainty.
8. Use the SDK's actual checkpoint and reactive query functions for observed
   remote state. Distinguish remote accepted from seen on local projection;
   a drained queue, global has-synced flag or missing row is not the
   per-intent business oracle. Keep accepted overlay/expected revision
   until the relevant authorized projection catches up or current denial/
   deletion is explicit. Test real lost response, crash, rehydrate and
   stable ID. No "last write wins" assumption. Preserve denied/deleted scope
   as distinct from a not-yet-replicated value. A later successful newer owner
   revision can supersede an observed accepted revision; never require an exact
   stale row value forever.

If the upstream contract cannot meet durable custody, authorization or
settlement without duplicate engine mechanisms, stop at the first falsified
profile, record exact source/artifact and choose a supported alternative
(e.g. API-only with its sole durable queue) by scoped decision. Do not build a
parallel sync engine, fake integration or weaken the invariant.

### P2 — reusable package and independent Host

9. Materialize only common logic demonstrated by both independently composed
   fixtures; keep both products' own schemas/commands. Use same exact packed
   library bytes for the claimed common runtime; prove clean import,
   declarations, peer closure and consumer onboarding without private source
   access. Add real GM profile/group and rejecting conformance.
10. Keep the direct path executable with no sync dependency installed.
    Demonstrate independent connection/credential/resource custody and close.
    Test bounded LMU profile separately when the admitted artifact is
    available; no claim that replacing a whole SDK/stream is already safe.
11. Document real commands, one quickstart and observed integration effort.
    Install, start, use, disable/close and reopen existing durable state
    through public API; no automatic data deletion when removing adapter.

## 4. State and recovery model

These are distinct facts, not one universal enum or a distributed
transaction across client and server.

| Fact | Authority / observation | UI behavior |
| --- | --- | --- |
| Local draft | Local durable store with actual commit | Saved locally; unsent if not admitted |
| Pending | SDK-native durable intent | Pending upload, may survive restart |
| Accepted | Owner's terminal receipt | Accepted remotely, not necessarily observed |
| Observed | Authorized replica at relevant revision/checkpoint | Up to date within named scope |
| Conflict / denial | Owner outcome; local authorized retained content | Explain and allow intentional resolution/export or policy erasure |
| Unknown / retryable | Actual unresolved dispatch / proven transient | Do not claim failure, completion or new command |
| Revoked / unavailable | Current policy or unavailable durable profile | Lock data/controls; do not rebind pending work to another principal |

Use owner-selected retention windows for pending work, supported command
versions, full receipts, compact replay guards, tombstones and allowed
offline cache. For P1 choose explicit finite fixture values and use clock
injection only for the time boundary, not fake storage/authority. Capture
deployment restore epoch separately from UI module generation. After
expiry/restore a stale device must rebootstrap current authorized scope;
quarantine or explicitly rebase/export authorized old drafts. No new
operation ID on retry of uncertain work; no resurrection from absence of
a row or expiry of a local cursor. Distinguish loss of access from deletion.

Account/Target switch: seal old ingress, cancel local waiting, fence late
results and transport callbacks, settle/retain the actual owned work,
close acquired resources, keep borrowed ones, then activate the new scope.
Use explicit removal/erasure policy; no cross-principal payload transfer.
Protected cache access after expiry refuses; remote revocation cannot
instantly erase copies on an offline device.

## 5. Evolution-ready ownership and selected LMU mode

Apply the already published
[competitive-plugin owner handoffs](https://github.com/agent-teams-ai/engineering-research/blob/main/docs/lessons/preimplementation-decisions.md#owner-follow-through-for-competitive-plugins).
[GM graph guidance](https://github.com/agent-teams-ai/get-modular/blob/main/docs/qualification/compiler-engineer-handbook.md#root-closure-and-replacement-planning),
[LMU continuous update outcomes](https://github.com/agent-teams-ai/live-module-updates/blob/main/docs/plans/foundation-delivery-plan.md#11-owner-required-continuous-update-outcomes-2026-11-27),
[EF OD-003](https://github.com/agent-teams-ai/extension-foundation/blob/main/docs/open-decisions/OD-003-module-runtime-and-public-spi-choices.md),
[Orchestrator OD-043](https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/main/docs/open-decisions/OD-043-extension-lifecycle-catalog-and-hot-update.md)
and [Platform integration plan](https://github.com/agent-teams-ai/agent-teams-platform/blob/main/docs/architecture/shared-research-integration-plan.md)
retain their actual ownership and accepted profiles.

| Capability | Current selected / future mode |
| --- | --- |
| Pure contracts or stateless helpers | No independent runtime lifecycle; ordinary compatible code |
| Finite command/query mapper | P2 compatible whole-cohort LMU pin/drain, new work useful while old allowed work retained |
| Query subscription / long-lived stream | P1/P2 explicit stop/actual unsubscribe/reconnect and cursor refresh; later qualified stream consumption/return/finalization retention |
| Queue uploader and DB writer | Exclusive current owner; seal, drain/reconcile original effects, then hand over or restart; no simultaneous writers by code update |
| Durable DB/schema/CRDT format | Owner migration and compatibility horizon, not generic LMU migration; incompatible candidate refuses |
| External plugin contribution | Future actual EF artifact/trust and supported LMU lifecycle; not a P1/P2 package or public SPI commitment |

Host compares old/new complete GM plan and affected bindings/consumers,
including a sibling using a shared queue or storage provider outside one
root's dependency closure. Use upstream plan facts and bounded full
recomputation, not a second graph planner. Keep unchanged borrowed resource
until actual retained work ends. Whole-cohort compatible update is adequate
for P2; selective replacement of arbitrary subgraphs is not claimed.

Retain exact original attempt/receipt on unknown publication or upload;
reconcile before another attempt or cleanup. New generation receives current
admission; old admitted finite computation may finish but receiver checks
applicable generation, current grant and revision, not a stale capability
snapshot. Late disposer cannot remove successor registration. Backward
compatible return to old code is a new authorized generation against current
state, not restoration of old rights or database rollback.

Record compatibility horizon for retained readers, writers, pending upload,
cleanup and old persisted intents. Schema/API version, SDK version, replica
epoch and LMU generation are separate. Test one supported mixed-version
pending-intent resume/refusal in first profile; no guarantee of arbitrary
versions or unlimited offline duration. Self-update when later supported is
an accepted management intent handled by an independent owner; caller must
not wait for its own retirement. No extra loader, broker or lifecycle engine.

For a future externally installed sync contribution the complete target is
verify/install -> activate -> useful authorized work -> update while admitted
old work remains coherent -> disable -> uninstall -> restart/reconcile,
preserving user data. Qualify that connected journey through actual EF/LMU
and product owners before claiming plugin support; finite P2 does not prove
that target. Record time and glue for author onboarding, actionable refusals,
bounded realm/evaluation budget and actual cleanup evidence. No hostile
isolation claim from signed code, import, Worker or static conformance.

## 6. Practical budgets and first acceptance

Use existing service, SDK and native resource metrics; no custom observability
platform. P1 records finite queue/payload, concurrency, storage and
replication/WAL budgets, retry ceiling or backoff, scope/credential lifetime,
and a control path that still works at a selected saturation point.
Test only one representative bounded case where saturation would prevent
stop/recovery; no production fleet/SLA number. Deny new admission explicitly
before exceeding a bound; never silently discard an admitted change.

Use the five critical E2E journeys in the initial plan. These implementation
steps refine their discriminators, not a requirement to duplicate each
assertion in separate tests. One test can prove transaction/receipt/replica
equality plus duplicate replay and revision conflict. Reuse FMS/CMS/
Foundation and upstream GM/LMU conformance; product fixture owns expected
business outcome. Use deterministic barriers or actual service/network cuts,
not arbitrary sleeps. Add a targeted pure test only if a critical invariant
is otherwise unobserved. All package/public surface, scope and runtime
qualification claims remain subject to actual native evidence.

No CRDT, mobile build, alternate source engine, public plugin runtime,
cross-instance execution transfer or generalized SDK generator is implemented
by this slice. See [SDK design](../integration/sdk-design.md) for the
cross-language contract direction and first useful API.
