# Sync Foundation — initial implementation plan

Status: owner-directed plan, 2026-11-27; implemented private TEST candidate
qualification continued on 2026-11-28. The original design checkpoint below is historical.
See [current qualification](../integration/qualification.md) for the private
package, executable journeys and exact evidence boundaries. Production
admission, benchmarks, npm publication and product adoption remain separate.
The owner-authorized [offline client contracts follow-through](offline-client-contracts-plan.md)
owns the next contract, onboarding and usable offline reference-Host delivery.
These are the initial delivery checkpoints. The [D11 plan](offline-sdk-boundary-completion-plan.md)
owns current standalone corrections over the delivered D10 baseline; the
[first release record](../release/first-public-release.md) records later public exposure.

Owner goal: all new Agent Teams products can be designed offline-ready now;
use one reusable, modular frontend/backend foundation and existing OSS engines.
Deliver one small working relational profile before broad product integration.
Support additional databases, mobile clients, independent installations and
editor collaboration through deliberately separate capabilities.

## 1. Authority and sources

This repository owns neutral synchronization mechanics and selected adapters,
not business rules or a second product database. Organization authoring policy
stays with [.github](https://github.com/agent-teams-ai/.github); upstream sync
architecture context is [proposal #475](https://github.com/agent-teams-ai/.github/pull/475)
at [853b709](https://github.com/agent-teams-ai/.github/tree/853b7097ca3f3556f423ab15e44e1bf51dedaa06/docs/architecture).
Keep the owner-local implementation plan here; do not copy those full studies.
Use [BOOTSTRAP](../../BOOTSTRAP.md) for exact foundation preparation and
[consumer readiness](../integration/consumer-readiness.md) for product handoffs.
The [first relational profile](../architecture/first-relational-profile.md)
specifies component ownership, exact implementation steps, SDK queue and
recovery laws; [SDK design](../integration/sdk-design.md) specifies the
usable public API, cross-language path and optional common tooling research.

Preserve [Orchestrator ADR-0048](https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/main/docs/decisions/0048-single-persistence-authority-and-logical-transfer.md),
[ADR-0114](https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/main/docs/decisions/0114-canonical-backend-stack-and-distributed-role-adoption.md),
[ADR-0115](https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/main/docs/decisions/0115-canonical-fully-local-v1-adoption.md),
[Platform ADR-0010](https://github.com/agent-teams-ai/agent-teams-platform/blob/main/docs/decisions/0010-fully-local-v1-and-shared-backend-profiles.md),
[Runtime v3](https://github.com/agent-teams-ai/agent-runtime/blob/main/docs/architecture/agent-runtime-greenfield-foundation-plan.md)
and [Identity plan](https://github.com/agent-teams-ai/identity/blob/main/docs/plans/identity-service-implementation-plan.md).
Native PostgreSQL is the Orchestrator local and hosted authority; client
SQLite is not a replacement for it. Fully Local needs no cloud account,
Identity, mandatory sync service or hidden hosted/local fallback.
Continuous multi-device sync is separately qualified; local V1 stays required.

The [competitive-plugin owner follow-through](https://github.com/agent-teams-ai/engineering-research/blob/main/docs/lessons/preimplementation-decisions.md#owner-follow-through-for-competitive-plugins)
is now published (Research #31, GM #260, EF #71/#72, LMU main f38f2e63,
Runtime #264, Orchestrator #112/#113, Platform #66, Foundation #489).
Apply its actual ownership and relevant lifecycle/capacity requirements at
sync seams. Coordinate with open [evolution #472](https://github.com/agent-teams-ai/.github/pull/472),
[bootstrap #448](https://github.com/agent-teams-ai/.github/pull/448),
[Stack #474](https://github.com/agent-teams-ai/.github/pull/474),
[LMU #12](https://github.com/agent-teams-ai/live-module-updates/pull/12),
Orchestrator #111/#114, Runtime #265, Platform #67 and Identity #2.
Open proposals are inputs, not accepted new contracts or dependency pins;
do not edit their branches or duplicate their work.

## 2. First delivery and strict non-scope

| In first useful delivery | Not in first delivery |
| --- | --- |
| Stable logical ownership/target scope and typed feature ports | A global data model, universal repository or database abstraction |
| One self-hosted PowerSync Open Edition + PostgreSQL projection | Custom CDC, transport, CRDT, scheduler, auth, WAL or event bus |
| One allowed offline draft edit through ordinary domain command + receipt | Generic row mutation, all product tables, shared Run/task claims |
| Node backend, actual Chromium client, independently wired second Host | Native iOS/Android/Electron support claims before target E2E |
| GM module assembly, FMS/source checks, lifecycle and LMU seam | Replace every implementation at runtime; cross-process or offline LMU |
| Exact packed private test artifact, runnable embedded TS SDK and integration quickstart | Npm publication now, generated multi-language SDKs, production rollout or product dependency migration |
| Preserve pending data and current auth at receiver | Global multi-master, P2P, E2EE, quota escrow, federation |
| Design optional document/file/API-only profiles | Implement speculative adapters, empty packages, unused abstractions |

First fixture: a small user-owned planning note, with create/rename/delete
and a protected per-workspace read projection. Use CAS for title edits,
not CRDT yet. The owner persists original command identity, payload fingerprint,
revision, result and necessary outbox in the actual transaction where needed.
Keep the fixture aggregate local to the fixture; it must not leak into the
library. First profile admits one pending immutable mutation per resource;
subsequent unsent text can remain a separate draft, no silent changed payload
or loss. Uncertain FIFO head may defer other writes; terminal known conflicts
must not poison later independent work. Second fixture: separately authored template metadata in an independent
Host/composition using the same installed artifact and the same semantic laws,
not the same application instantiated twice. A separate client instance of the
first Host establishes multi-device behavior, not library independence.

## 3. Design selection

| Alternative | Advantages | Limit / disposition |
| --- | --- | --- |
| Direct API + durable local store | Simplest no-service path, any backend | Local refresh and mutation recovery only; keep direct profile for Fully Local |
| PowerSync | Ready selective CDC, local SQLite, durable upload queue, SDKs for multiple devices | Server-authoritative relational profile; exact Open Edition, storage/queue and platform evidence required; first candidate |
| Electric | Existing PostgreSQL Shapes read path and fan-out | Write API and durable local intents separate; fallback if first relational qualification exposes a real gap |
| TanStack DB | Reactive query collections, adapters, optional offline transactions | Optional view layer on top of PowerSync, or sole API-only write owner; no duplicate persistence/retry; qualify exact release channel |
| Automerge Repo | Independent document causality/storage/network sync | Structured documents only; future feature, not business-state engine |
| Yjs + Hocuspocus | Existing editor integrations and self-hosted collaboration | Optional text editing module, one engine per document, separate auth/publish boundary |
| Loro, Couch/Pouch, RxDB, other | Different CRDT/document/replication capabilities | Use the central comparison; no second engine unless a real requirement fails |

No mandatory paid service. [PowerSync service](https://github.com/powersync-ja/powersync-service)
Open Edition Apache-2.0 (license changed in 1.28.0); verify exact service image,
SDK, native binary and license/NOTICE closure. Use official SDK/connector,
actual storage/queue/checkpoint functions and approved native storage.
PowerSync supports multiple source families with different maturity; qualify
PostgreSQL first, not PostgreSQL-to-PostgreSQL multi-master or arbitrary DB
sync. Other product stores may use their own API plus a proven client engine.
See central [technology comparison](https://github.com/agent-teams-ai/.github/blob/853b7097ca3f3556f423ab15e44e1bf51dedaa06/docs/architecture/sync-foundation-library-design.md).

## 4. Source ownership, layers and dependency graph

Start with the smallest materialized platform-library module for the
relational sync capability; exact physical package/module boundaries come
from the adopted FMS profile. Logical roles below are not a list of mandatory
directories or empty npm packages. Extract package boundaries only when
independent dependency closure or consumption requires them. The closest
reference is LMU's [actual FMS source profile](https://github.com/agent-teams-ai/live-module-updates/blob/f38f2e634e7b9e28e4294f1ea8f7ead909e35ab9/architecture/feature-module-profile.json).
Start with one package workspace/module and curated entries where dependency
closure permits. Illustrative initial ownership:

```text
src/
  index.ts                      # portable public surface
  features/relational-sync/     # one cohesive capability
    application/                # used contracts, coordination, owned ports
    adapters/                   # actual PowerSync bindings
    composition/                # explicit factories and optional GM entry
    testing/                    # only reusable laws that have actual callers
  ...                           # platform-specific curated entry files
fixtures/                      # two independent Host compositions, not product code
```

Keep a separate adapter package when a mandatory SDK dependency would leak
into the ordinary root or its installation/declaration closure. Browser and
Node entries must be independently importable, not a barrel that loads both.
Create only occupied directories and actual public exports. A separate domain
layer is justified only if the library has its own deterministic invariants;
consumer aggregate rules never move here. Add source and FMS profile coverage
for every materialized role in the same change.

| Role | Owns | Must not own |
| --- | --- | --- |
| contracts | Portable status, admission/receipt/error semantics actually used by both fixtures | Universal domain IDs, transport DTOs, generic CRUD |
| application (client) | Headless intent coordination and query observation where SDK does not already do it | Second queue, second cache, UI state, authorization |
| application (server) | Narrow invocation/receipt mapping into owner callbacks | Transaction implementation, owner permissions or domain rules |
| adapters | Actual PowerSync connector and platform-specific resources | Duplicated engine algorithms or cross-product SQL |
| composition | Typed factories, feature group and selected Host entries; optional GM and LMU integration | Second resolver, service locator, lifecycle framework |
| testing | Focused semantic laws and independent Hosts | Production runtime dependency or new test framework |

```mermaid
flowchart LR
  App[Product application] --> Domain[Product domain]
  Infra[Product infrastructure] --> App
  Infra --> Contract[Sync contracts]
  Client[Headless client mechanics] --> Contract
  Server[Server integration mechanics] --> Contract
  PS[PowerSync adapter] --> Client
  PS --> Server
  PS --> SDK[Upstream SDK]
  Host[Product / fixture Host composition] --> Infra
  Host --> PS
  Host --> GM[Get Modular]
  Host -. admitted optional update .-> LMU[Live Module Updates]
```

Arrows are source dependencies, not ownership or execution flow. The ordinary
portable entry has no Node, DOM, React, Electron, SQL driver, GM, EF, LMU,
Identity, or Engineering Foundation runtime import. Platform-specific adapter
exports have their own dependencies; a browser bundle must not load Node/native
bindings. Use GM at real Host composition seams under CMS: inert declarations,
typed closed dependencies, feature-owned public group, explicit alternatives,
one complete profile; no factory imports the resolver or arbitrary graph.
Use actual public Resources where acquisition requires cleanup and Observation
where its actual semantics fit a replaceable state subscriber. Do not add a
module or abstraction for a private helper. See BOOTSTRAP and upstream
[CMS authoring authority](https://github.com/agent-teams-ai/get-modular/blob/main/docs/architecture/common-assembly.md#consumer-module-standard).

## 5. Contracts to design first (illustrative, not final exported API)

Keep owner ports in each consumer. Shared types emerge from both concrete
fixtures, not from a generic SyncEntity schema. No forced change to existing
product ID, wire or version policy. The illustrative shape is not a new
wire/API commitment or a mandatory DTO: owner contracts may already express
all three fields. Derive exact shared types from first real SDK and both
consumer seams.

```ts
// Candidate semantic shape; no new global wire protocol.
type Intent<Command> = Readonly<{
  requestId: string;   // owner-defined stable request identity
  targetId: string;    // exact owner authority, never fallback
  command: Command;    // owner-versioned, validated at receiver
}>;
type Receipt<Accepted, Conflict> =
  | { kind: "accepted"; value: Accepted }
  | { kind: "conflict"; detail: Conflict }
  | { kind: "rejected"; code: string }
  | { kind: "unsupported"; code: string };
type Submission<Accepted, Conflict> =
  | { kind: "settled"; receipt: Receipt<Accepted, Conflict> }
  | { kind: "retryable"; code: string }
  | { kind: "unknown" };
```

Owner-specific payload/schema, principal, tenant/workspace scope, expected
revision and fingerprint bind the actual command/receipt at the receiver;
operation identity uniqueness is scoped to the owning authority and defined
actor/operation scope, not an untrusted caller's assertion. A verified
principal and a stable origin/scope determine that identity across credential
refresh; changing account or Target must not move a pending intent into a
new authority. Never log secrets or raw protected payloads in sync diagnostics. Use the owner
command identity rule (current Orchestrator ADR-0071 supersedes ADR-0061,
which superseded ADR-0018). The caller request ID and a server-owned durable
Operation identity have different lifetimes. Persist original request handle
before dispatch and separate returned Operation handle after acceptance;
never derive an Operation name from a retry key. No global idempotency registry. Host establishes
current auth through actual transport/owner adapters. Reject same identity
with different payload or target; unknown receipt readback/retry uses original
identity; don't synthesize a new operation. Do not create a second receipt
journal if the product already owns one. Separate cancellation of waiting,
cancellation of local unsubmitted intent, and accepted operation cancellation.

Client query/watch returns the feature read model and completeness/freshness
status; use native reactive queries, not custom universal SQL/query DSL.
UI status is not one boolean: local durable, pending upload, remote accepted,
replicated observation, conflict/rejected, retryable/unknown, offline
unavailable. No success on memory-only fallback. Keep rejected recoverable
work visible/exportable if authorized; permission denial never silently
remaps to another account/Target.

Server accepts owner-defined command through existing application API.
Persist invariant-checked mutation and terminal receipt atomically; current
authorization and expected revision checked at mutation boundary. Repeat
same immutable receipt or its current-authorized equivalent response on replay;
do not expose historical protected content to revoked actor. External effects
and accepted operation execution belong to their existing owner, not upload.
An absent receipt is not proof of no effect if prior attempt may still commit.

Optional document, attachment and API-only ports are design seams only.
Do not predeclare production interfaces for all future engines; describe
scope and qualification gate and add narrow contracts when actually selected.

## 6. Concrete first profile flow

1. Source: owner PostgreSQL transaction and explicit authorized versioned
   projection (publication-eligible tables, minimal columns and scoped ACL).
   Use actual PowerSync source replication and Sync Streams; no SQL credentials
   in clients, no private aggregate tables, no universal shadow DB.
2. Read: authorized subscription -> native client storage -> feature query.
   Source projection lag/coverage is explicit; no fake completeness.
3. Write: admitted local intent and durable optimistic state written atomically
   or deterministically recoverable from the sole SDK queue. Confirm actual
   SDK semantics, not merely a local-only row. Use upstream connector and
   queue APIs, mapping to ordinary application command; no direct SQL CRUD
   endpoint. Confirm the SDK's exact uploadable-row and transaction boundaries
   in the first spike: local-only rows must not be assumed to upload. Server
   validates current authority and persists receipt.
4. On terminal conflict or denial, persist visible terminal outcome before
   completing SDK queue; on transport error or unknown commit retain original
   intent identity. Handle independently admitted later work; if upstream FIFO
   cannot provide the required settlement/recovery semantics without a duplicate
   queue, reject this profile or use a supported single-owner route.
5. If the durable terminal record and SDK queue completion cannot commit
   together, use ordered, idempotent settlement: persist the terminal outcome
   first, retry the same command or read its authorized receipt after a crash,
   then complete the original queue entry. Prove that overlay cleanup cannot
   hide a conflict or revert to a stale projection; keep a receipt/expected
   revision until the correct observation (or an explicit denial) is known.
   Do not introduce a competing queue. Accepted receipt is distinct from
   checkpoint/observed projection and independent backup. Use native checkpoint mechanisms and actual readback.
   Test queue settlement after crash, resnapshot, account switch and migration.
6. On logout/target switch close or fence active callbacks/subscriptions;
   partition local storage by verified principal, target and scope. Before
   reconnect upload reauthorize and rebind filters. Protected offline cache
   uses owner-defined access expiry; revocation cannot instantly erase copies
   from a disconnected device. Old epoch/receipt/cursor rebootstrap must not
   resurrect deleted data. Preserve authorized pending work during recovery.

Product-specific mutation laws remain with application/transaction owners.
No sync service, projection replica or queue is required for direct local
backend operation. A failed sync does not switch authority or run tools again.

## 7. GM / LMU / extension design

Mandatory authoring readiness: feature-owned state and durable work belong
outside replaceable implementation instances; pin versioned schema/contract
and engine adapter to the admitted profile. The outer Host owns authoritative
generation, admission and credential lifetime. Reuse GM Core/Assembly and
Resources in actual fixture composition, not in pure contracts.

Use [LMU cooperative operation](https://github.com/agent-teams-ai/live-module-updates/blob/main/docs/decisions/0001-cooperative-update-profile.md)
through its exact reviewed private packed artifact or subsequent published
release, not copied source, fake API or an assumed stable npm package. Plan
one controlled replacement of a compatible stateless command/query
implementation while an admitted finite operation is retained. Host borrows
the same canonical durable intent store; old and new never independently own
the same queue or resource. New admissions see B; old compatible finite work
settles through its registered continuation; receiver rejects unauthorized or
stale generation effects. Use actual LMU publication/unknown reconciliation,
Resources cleanup and existing contract laws. Test no loss of draft or pending
work, no duplicate upload, generation fencing and eventual resource cleanup.
A paused caller is not stopped work. An update with incompatible data schema
refuses or uses explicit owner migration; rollback cannot undo accepted data.
Use GM old/new complete plan and changed binding facts, including affected
siblings and borrowed resources outside a selected root. Keep state/receipt
custody and generation/authority/compatibility horizons separate. Seal/drain
exclusive uploader ownership before handoff; a late disposer cannot clear a
new generation. Whole-cohort update is enough for the first qualified profile.
For future stream or installed-plugin profiles use actual consumption lifetime,
independent self-update, bounded realm/retention/control budgets, EF trust and
complete install/use/update/disable/uninstall/restart evidence. Do not implement
these stronger profiles in P1/P2. See [selected modes](../architecture/first-relational-profile.md#5-evolution-ready-ownership-and-selected-lmu-mode).

LMU's selected cooperative envelope is one Node/Chromium realm with finite
trusted calls, not a durable offline/stream/cross-process migration proof.
A long-lived PowerSync stream, native DB owner, credential rotation or SDK
replacement is outside first live-overlap claim; controlled stop/drain/restart
with preserved state until separately qualified. Do not force every sync
feature to use LMU or EF at runtime; hosts choose the applicable qualified
profile. EF owns signed extension artifact admission/distribution; no extension
runtime or public SPI claim here. If available private LMU artifact is not yet
admissible, implement the static core seam and keep the actual live profile
unqualified; don't build another update engine to pass a test.

## 8. Delivery checkpoints and estimates

All LOC are incremental authored source/test estimates excluding generated
code, dependencies, reusable upstream test suites and tool-generated config.
No test count/LOC target. Reliability is target, not measurement.

| Work package | Concrete deliverable | Prod LOC | Test LOC | Complexity / reliability target / confidence |
| --- | --- | ---: | ---: | --- |
| P0 | Reviewed architecture, bootstrap, handoff | 0 | 0 | 3 / 8 / 9 |
| P1a | Foundation admission, real fixture schema + command/receipt and native direct profile | 200–400 | 200–400 | 5 / 8 / 7 |
| P1b | Actual PowerSync SDK/service; narrow client/server ports and queue mapping | 400–700 | 500–900 | 6 / 8 / 7 |
| P2 | Independently wired second Host, pack/export split, GM conformance and bounded LMU seam/profile | 350–850 | 500–1,000 | 7 / 8 / 6 |

First relational foundation total: **950–1,950 production LOC and
1,200–2,300 test LOC** (same central P1/P2 estimate). The first curated
embedded SDK and runnable quickstart are part of P1/P2, not another SDK
runtime package. The bounded LMU
integration assumes available upstream artifacts; revise this estimate if
actual lifetime/compatibility evidence adds a material risk. Product adoption,
future native targets, alternative DB, CRDT, attachment, federation and
production operations are separate. No work starts on those simply because
their names appear here.

P0: establish one proposal, review owner sources and resolve bootstrap route.
P1a: create only actual feature/module roles, exact strict toolchain and
native lock, existing Foundation recipes/gates, first independent expected
fixture behavior. Keep direct local/no sync executable; run real PostgreSQL.
P1b: acquire selected exact OSS service and SDK, prove one offline/reconnect
journey and queue/error laws; use existing GM composition with real entries.
P2: reuse packed implementation in separately composed second Host, qualify
actual target builds and run native quality and release-candidate checks.
Qualify bounded LMU as a named, separately evidenced part of P2 when its
artifact is admissible; if not, only the static relational profile may be
qualified, and LMU remains an explicit outstanding capability. Pin exact archive integrity;
consumers may use reviewed local pack or immutable artifact before publication.
No products wait for P2 to implement ordinary owner-local architecture.
No runtime code until bootstrap/selected dependency and first semantic
contracts are resolved; no speculative scaffold presented as readiness.
Follow the step-by-step [first profile](../architecture/first-relational-profile.md#3-powersync-integration-sequence).
Record exact observed engine/API gaps before choosing a fallback.

## 9. Minimal risk-based verification

Prefer a small number of real multi-step E2E scenarios. Combine meaningful
positive/negative cases rather than tests for every getter, DTO, helper,
generated file or line. Required inherited quality/FMS/CMS/public contract
gates still apply. Targeted unit/property tests only for a subtle pure
invariant not discriminated by the E2E (e.g. settlement classification).
No coverage quota, duplicate runner or framework. Reuse upstream conformance.

| Critical scenario | Real discriminator |
| --- | --- |
| Direct offline and import isolation | Ordinary direct Host starts and works with WAN denied and no sync dependency; portable packed entry imports in Node/Chromium without unrelated native/UI/runtime packages |
| Durable offline edit | Two clients, edit offline, kill/restart, reconnect, compare actual owner row + receipt + both projections; drop ACK and retry same ID; changed fingerprint refuses |
| Conflicts and recovery | Two offline edits with same expected revision, one accepts one visible conflict; retained authorized draft; terminal failure does not block independent intent; disk/eviction or old schema refuses false durable save |
| Scope and deletion | Two workspaces, revoked grant while disconnected, stale intent denied, forbidden projection absent; delete then stale resume cannot resurrect; logout/account switch cannot leak |
| Independent composition + update | Same packed SDK in independently wired Hosts with runnable quickstart; negative missing/incompatible GM dependency; qualified LMU compatible replacement keeps canonical state, shared owner and queue, denies stale effects and retains actual cleanup receipt |

Use actual service/database and actual browser; do not substitute mock network
or in-memory durable storage. For one real fault boundary a deterministic
injected lost acknowledgement is appropriate; verify persistent outcome.
Separate design/implementation/CI/publication/adoption claims and attach exact
head, locks, image/archives, actual results and negative controls. Measure
basic queue depth, replication lag, bytes and recovery; no throughput/fleet
SLA from a note fixture. Native mobile/desktop and actual local agent runtime
qualification remain separate owning profile E2Es.

## 10. Follow-on capabilities (not authorized by first slice)

- API-only adapter (any backend) if a second concrete product needs it;
  TanStack DB as sole offline transaction owner where qualified. Optional
  TanStack reactive view adapter over PowerSync must not own a duplicate queue.
- Attachments using upstream PowerSync helpers and existing product transfer
  and digest/manifest ports; metadata availability is not content availability.
- Automerge Repo for independently editable structured documents and/or
  Yjs + Hocuspocus for collaboration in editors. One canonical CRDT format
  per document, separate current authorization and validated publish revision;
  no changing a running agent's admitted instructions.
- Native Electron, React Native and future Swift/Kotlin/Flutter SDK profiles;
  app shell, secure local storage, suspension/eviction and upgrade evidence
  per actual target. Existing public wire/API contracts, not mandatory TS on
  every device.
- Independent Target transfer, local execution evidence, federation and
  delegated authority only via separate owner decisions. No shared task claims,
  global quota or grant modification under partition.
- Common SDK tooling is now an independent, owner-directed workstream in
  [Engineering Foundation #491](https://github.com/agent-teams-ai/engineering-foundation/pull/491).
  Its embedded-library profile reuses current Foundation/Stack gates; service
  generation and native binding qualification progress independently. Sync
  P1/P2 does not depend on a new shared generator, a Foundation release, or
  a native component. No runtime Foundation import. See [SDK design](../integration/sdk-design.md).

## 11. Consumption, publication and definition of done

For greenfield products, record the readiness seams now in existing feature
designs using [consumer guide](../integration/consumer-readiness.md).
After P2 exact packed TEST artifacts exist, integrate the first bounded
non-authority feature through owner review. No floating branch installs,
copying library source into projects, or unpublished fake package references.
Use existing package/release/registry checks and immutable archive digests.
An exact private artifact can be consumed before public npm release only
within its qualified scope; deployment distribution and public SPI are separate.

Publication is an explicit follow-up milestone tracked in
[issue #2](https://github.com/agent-teams-ai/sync-foundation/issues/2).
After exact packed qualification, check package names/scope and ownership,
license and public exposure decision,
provenance/SBOM, registry auth, tarball contents, migration/changelog and fresh
external install. At this initial checkpoint the repository was private;
public exposure was subsequently reviewed for the recorded 0.1.0 release.
Later registry publication still requires its explicit release approval.
Move consumers from reviewed local/packed artifacts to exact
published pins with an ordinary migration; track completion separately.

The first design checkpoint contained this plan, BOOTSTRAP, agent routes,
consumer guidance and author review. Subsequent owner-authorized implementation
now uses the same PR. Its current source-bound native and installed-package
E2E, independent review, upstream admission and merge evidence are tracked by
the [qualification guide](../integration/qualification.md) and PR checks.
The historical checkpoint is not a claim that implementation is absent, or a
substitute for the separate production admission and release gates.

## 12. Author review corrections (planning evidence only)

| Pass | Finding | Resolution |
| --- | --- | --- |
| Ownership and source policy | Identity is a service, not a suitable layout template for neutral library code | Use actual LMU platform-library role and optional adapter boundaries; keep FMS/CMS and complete applicable bootstrap, no empty roles |
| Dependency/toolchain | Newer Stack/Foundation graphs are not yet automatically recognized by accepted central checker | Read #447/#474 and native tooling at P1; explicit qualification, no stale forked versions or bypass |
| Scope/minimalism | A common query engine, generic row commands or predeclared future interfaces would recreate engines | One meaningful relational slice, upstream queue/query/checkpoint, feature-owned ports, only actual entries |
| Crash/authorization | Durable receipt, queue settlement and observed projection have different completion boundaries; account switch can accidentally rebind pending work | Ordered idempotent settlement, stable scope, current receiver authorization, explicit observation/overlay recovery; test actual upstream SDK |
| Composition/lifetime | Hot replacing a long-lived sync stream could create competing uploaders; static profile cannot prove LMU | One Host-owned queue/state, finite compatible LMU fixture and fenced effect, static qualification separately named |
| Tests/release | Test-per-file, broad native target claims and implicit private-to-public publish inflate scope | Five critical journeys, existing required gates, independent packed Hosts; separate release issue and public exposure review |
| Published research and evolution PRs | A selected root does not identify all affected consumers; plugin target is stronger than a finite replacement | Full graph/binding/custody boundary, modes and mixed versions; separate complete installed-plugin/stream/realm profile, no new runtime mechanism |
| PowerSync exact public API | Batch can split transactions; checkpoint mode and queue drain do not prove business receipt; unknown FIFO head may block | One uploadable command/transaction, stable supported checkpoint, durable terminal-before-complete, truthful blocked-head and observed revision |
| SDK ergonomics and portability | Universal generator or protocol would conflate embedded code, service SDK and native offline engine | Actual embedded curated API and runnable example, explicit ownership, upstream language SDK and product wire contracts; shared generation tooling separately scoped |
| Accepted ADR chain | ADR-0061 was itself superseded by ADR-0071; a request identity is not an Operation resource | Clarify fixture request key vs server-owned Operation, current owner resolver, distinct retention and opaque Operation handle |

These are author review passes and document corrections, not independent approval,
executed native checks or qualification. Those planning questions now have
concrete selected toolchain, queue/settlement, projection and LMU artifact
implementations in this PR. The [qualification guide](../integration/qualification.md)
records their source-bound native evidence and the accepted immutable bootstrap
caller route. Actual hosted results remain attached to the exact source head in
PR checks. Every claimed profile still requires its own successful execution.
