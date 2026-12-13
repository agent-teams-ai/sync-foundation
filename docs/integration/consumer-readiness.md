# Consumer readiness — use the architecture now

Status: integration guidance; not a product ADR or adoption claim.
[D12](../plans/standalone-developer-experience-plan.md) owns the current standalone
developer route; the [initial plan](../plans/initial-implementation-plan.md) retains
the original design. Product feature owners remain authoritative.
These requirements are for applicable durable features, not every helper.
Start with the [runnable frontend/backend walkthrough](offline-client-quickstart.md),
then use the checklist below when substituting your own feature and authority.

## Design feature ownership before adoption

When designing a new owning feature, add a short record to its existing
architecture/ADR (no new central per-field registry):

- State/data owner, stable resource and operation IDs, scope/Target and
  independent local authority. Classify important data as authoritative,
  mergeable, append-only facts, derived, device-only or sensitive.
- Versioned feature commands/queries; appropriate revision, stable
  idempotency/receipt and transaction/outbox rules. Do not invent a second
  journal when the existing owner has one. No offline flag in domain logic.
- Authorized query projection and explicitly admitted offline edits; owner
  defines conflict/deletion, access expiry, retention and recovery. Every
  meaningful user-authored class has an explicit recovery and sharing policy;
  sync is not backup. Preserve permission/authority separation.
- Feature-owned headless client ports for query/watch and command/draft
  operations; feature-owned semantics distinguish local durability, pending work,
  uncertain outcomes with an explicit recovery or retry policy, acceptance and
  observation, business conflict or denial, and terminal failure. A lost
  acknowledgement does not prove failure.
  Rendering and temporary UI state are separate. Keep durable state and
  retry ownership outside replaceable module instances.
- Real composition seam under adopted FMS/CMS: ordinary direct API, local Host
  or selected sync adapter. Preserve current contract/revision and Target;
  no mandatory cloud or second database in a fully local product.

These decisions permit ordinary backend/frontend implementation immediately.
The SDK has an installed-artifact qualification route. Its
[offline client extension](offline-client-quickstart.md) supplies concrete
reference authoring/Host contracts; read its current exact-head evidence before
adoption. Select an exact published version or a separately qualified retained
archive. Do not implement an independent generic sync engine, modify accepted ADRs
or block unrelated development while an additional profile is being qualified.

## Feature and backend integration checklist

| Boundary | Concrete work owned by the application |
| --- | --- |
| Command admission | Define immutable request identity, semantic payload, scope and saved-draft revision. Durably retain the original before sending; a retry reuses it. |
| Receiver and receipt | Authorize the captured principal/Target, validate the command, and commit its effect and terminal receipt in one owned transaction. Same ID/same payload resolves its original result; changed payload refuses. |
| Client adapter | Use public `createPowerSyncConnector`/uploader options: table, decoder, owner submission, durable receipt persistence and scoped credential method. The SDK supplies ordering, not the feature schema or business outcome. |
| Queue composition | Keep one native upload owner per database. Use one allowlisted route per feature with the public routed connector, never separate table-specific uploaders on the same FIFO. The adapter still accepts one insert per transaction. Qualify the owning feature admission and lifetime separately; see [D13](../plans/remaining-standalone-profiles-plan.md). |
| Independent direct custody | Use the optional bounded Node/SQLite reference in `fixtures/powersync-node/notes-direct-custody.ts` as an example of a separate direct profile, not a second queue layered on PowerSync. Keep the original's fixed owner window, durable receipt and explicit resume; a continuity hold survives reopen. See the [D16 qualification boundary](../plans/remaining-standalone-profiles-plan.md#d16-bounded-direct-client-implementation-checkpoint). |
| Reads and UI | Map your authorized projection and draft contract to local-save, pending/unknown, accepted and observed states. A queue becoming empty does not establish a fresh projection. |
| Host and storage | Capture scope once, distinguish acquired/borrowed handles, fence stale callbacks and retain failed cleanup. Specify creation, reopen and schema upgrade separately from restore; never erase pending work to recover from an error. |
| Backend persistence | Use the owning application's accepted ORM/transaction adapter. New ordinary TypeScript/PostgreSQL persistence follows the [MikroORM standard](https://github.com/agent-teams-ai/.github/blob/196356a0f1f1d7fddcede5afcbb9d6fa4ee2c7c8/docs/backend-stack.md#orm-first-persistence-and-direct-driver-exceptions); the disposable reference's raw SQL is not a new product default. |
| Changed-feature qualification | Run the same public-package route with your actual success/refusal, lost-response, offline reopen, access and cleanup boundaries. Keep domain changes, integration wiring and test scaffolding distinct in the source inventory. |

The example demonstrates one Notes feature against a stable owner by default.
Optional shared-tab and explicitly held restore-only routes are described in the
[quickstart](offline-client-quickstart.md). The installed mixed-owner E2E is a
headless composition, not a mixed-feature UI. The [contract reference](offline-client-contracts.md)
describes the stronger profiles without turning their feature factories into SDK exports.

## Intended first adoption map

| Consumer | Seam now | First optional connection / restriction |
| --- | --- | --- |
| Orchestrator | Work Coordination's admitted metadata command/receipt, ETag and Operation boundaries; native PG authority in each Target | Planned frontend Task metadata draft; the receiver and UI are not materialized by this SDK fixture. No shared claim/Run/quota replication |
| Agent Runtime | Actual provider offline capability, operation identity, receipts, generation and immutable execution/artifact provenance | Result transfer/read projections only when owner needs them; no second operation journal or sync-triggered execution |
| Platform | Target identity, scoped query and grant/billing/deployment ownership | Authorized projections or user-authored preference/draft; no mutable shared quota or grant replicas |
| Identity | Existing account binding/lifecycle revision, current product receiver policy and local-principal independence | No normal sync dependency; no token/secret replication or remote account requirement for Fully Local |
| Future frontend | Headless feature queries/commands/drafts, durable storage adapter seam, explicit Target and UI statuses | Node/Chromium first; actual mobile/desktop SDK and storage evidence before advertising support |

Products use the same semantic source authority and do not copy a PowerSync,
Automerge or Yjs transport into each feature. One qualified adapter library
can serve multiple bounded contexts; each owns its own projection and
business commands. Local native PostgreSQL in Orchestrator remains the
authority; optional client SQLite remains a projection/intent store.

## Connect the first artifact

Use the exact published `@agent-teams/sync-foundation@0.3.0` pin. Its
[release record](qualification.md#released-030-and-exact-main-qualification-2026-12-13)
records the verified registry integrity, signed provenance and installed consumer.
For a source candidate, follow the
[SDK-only archive installation](universal-sdk.md#install-the-qualified-sdk-archive-in-a-fresh-project)
with its exact source-bound artifact. For the exported example, follow its own
[install, configure and build steps](offline-client-quickstart.md#2-install-configure-and-build)
in the exported directory and preserve its manifest and frozen lock. The 0.1.0 release
predates the type-only `./contracts` entry; D9–D12 introduced that boundary
and the ordinary developer route. Their dated records remain historical.
Verify archive integrity and peer/runtime closure. For local development use
the existing Foundation local link/pack route where supported; validate ordinary
isolated install as well.
Do not point a production dependency at a mutable branch, copy private
deep-import sources or invent an npm version that has not been published.
Use the consumer's actual composition adapter and existing SDK/API; prove
offline edit/restart/reconnect, scoped access, lost ACK, conflict and
no-sync direct profile on the actual adopting feature. Record adoption
separately from library fixture qualification.

LMU: keep canonical state, durable pending work and receipt custody outside
replaceable implementation; qualify the actual admitted generation and
cleanup policy. Compare old/new whole GM plans and affected/shared owners,
not just the selected root. Preserve current receiver grants, actual retained
work, old reader/writer compatibility and safe stop of the exclusive uploader.
No implicit live SDK/data migration or implicit erasure on uninstall.
See [first profile](../architecture/first-relational-profile.md) and
[SDK design](sdk-design.md). Optional document/file
profiles have distinct contracts; no mandatory extra adapter dependencies.

The published 0.1.0 archive's SHA-256 is
`859380ff69d1111a8fba05b9f0eaa111a86f8b91593bfeed595531c9d7ee6ccc`;
its signed provenance binds source commit `5d5ec069a49e963d716b91ed40e80b814917070a`.
Move each actual consumer to an exact published pin via a reviewed migration,
then remove its temporary artifact wiring. Publication does not claim product
adoption. The [first release record](../release/first-public-release.md) and
[historical preflight](../release/preflight-20261129/README.md) preserve the
release boundaries and earlier private-artifact evidence.

The [remaining-outcome table](../plans/offline-client-contracts-plan.md#6-explicit-limits-and-production-handoff)
keeps product adoption, production Identity/cached-access policy, long-offline
retention and server restore, storage/service operations and product rollout
separate. Completing the two reference Hosts does not complete those outcomes.
Legacy Desktop is reference-only for this greenfield increment.

## Work metadata adoption contract

The smallest planned product connection is a future frontend's Task subject and
description draft. Work Coordination owns the Task, authorization, ETag, receipt,
Operation and PostgreSQL transaction. The frontend owns durable editing and
visible recovery; its Host captures the account/Target store and uploader.
PowerSync retains the single native queue. This slice introduces no Task
lifecycle, assignment, Run dispatch or quota changes. [Work owner][work-owner]

This mapping uses Orchestrator `88e3d6081055b3d16b0369197729adab2fa2867d` and the
Sync reference implementation merged in
[`1c26fae`](https://github.com/agent-teams-ai/sync-foundation/commit/1c26fae5b8bd5872e60faf433131d0a479a1068e).
The golden Protobuf is admitted for the bounded ADR-0103 sandbox; it is not a
shipped product API. Materialize through the owner's existing generation route,
not copied Notes types or a second Sync IDL. Refresh the owning contracts at
actual adoption. [Task wire source][work-tasks] [Control wire source][work-control]

| Boundary | Required product mapping |
| --- | --- |
| Create | `CreateTask` supplies the bound Project `parent`, command identity, subject and description. Preserve the owner's create defaults; these strings do not have UpdateTask's optional-presence contract. Retain a local draft identity until the owner returns a Task resource; never derive a Task name from `requestId`. |
| Update | `UpdateTask` supplies canonical `name`, opaque `etag`, command identity and a nonempty, duplicate-free mask containing only `subject` and/or `description`. Every masked value is present and every present value is masked. Absence is invalid; `description: ""` deliberately clears it; subject remains nonempty. |
| Concurrency | Retain and compare opaque ETags for owner CAS. Never increment, parse, sort or apply Notes' numeric `>=` observation rule. A stale ETag preserves the draft and requires an explicit choice against newly authorized data. |
| Draft and request | Save acknowledges durable bytes and returns a local editing revision. Atomically retain the original pending-request handle with admission. Repeating the same saved revision and semantic admission finds that identity. A deliberate conflict resolution against a new ETag is a distinct intent even if its text is unchanged. |
| Operation | After acceptance, separately persist the complete server-owned Operation name and retention metadata. Never construct it from the request ID. An accepted Operation may be nonterminal; acceptance is distinct from Task success and local observation. |
| Observation | Use authorized queries and the owner's snapshot/feed watermark or result correlation. A matching ETag can identify the accepted snapshot; a different opaque ETag does not establish that it is later. Without suitable evidence, retain the accepted state. Missing projection data or an expired cursor does not prove deletion or no effect. |

These responsibilities follow the existing [admission contract][work-admission]
and [ADR-0071][work-identity]; they do not declare new shared DTOs. Continued
editing creates a separate newer draft, never a changed in-flight command.
Create-and-place, if later selected, must retain separate `CreateTask` and
`PlanWork` identities: failed placement leaves the created Task intact. Placement
is outside this metadata slice.

### Resolution and user actions

Resolve the original scope, descriptor and request ID through
`ResolveCommandOutcome`. The receiver checks current authorization before
disclosing retained results. Keep transport failure separate from its four
owner outcomes. [Admission semantics][work-admission]

| Fact | Presentation and permitted recovery |
| --- | --- |
| Local save or pending command | Show saved-on-device separately from pending/outcome-unknown. Keep the original identity and allow continued editing of a distinct draft. Timeout, wait cancellation or HTTP 401/403 does not prove business rejection. |
| `accepted` | Retain and inspect the Operation handle. Distinguish nonterminal acceptance, terminal owner result and authorized projection observation; preserve a newer draft. |
| `rejected` | Present the retained refusal and currently permitted action. Conflict recovery may create a deliberate new intent after requery and review; it never changes the old payload. |
| `expired` | The result is no longer available. Preserve draft and recovery handle; use currently authorized reconciliation/export. Expiry is not proof of failure or permission to recreate the effect. |
| `not_seen` | No durable receipt is currently known. An earlier in-flight attempt might still commit. Only the original, still-valid command may follow the owner's supported retry policy; do not mint a fresh identity automatically. |

Host opening captures immutable Target, principal and canonical Tenant/Project.
Verified transport context establishes actor/grants; form fields and saved
workspace files cannot select authority. Refresh preserves that binding; account
or Target switching seals the old Host and retains its original queue. The
product authorization owner supplies cached-access expiry and revoke behavior.
Fully Local retains its independent local-principal profile. The reference TEST
lease does not select a production privacy policy. [SDK boundary][work-sdk]
[Identity/access owner][work-iam]

### Implementation and acceptance

The [readiness record][work-readiness] passes five gates for ADR-0103's bounded
sandbox, including planned Work metadata. ADR-0117 additionally requires the
pending, bounded module-foundation reconciliation and actual consumer/lifecycle
evidence before business assembly. Larger growth envelopes do not block a
smaller qualified one. First role materialization or a new handler retains its
existing placement and real process/transport qualification. These engineering
gates are not automatically owner-decision blockers. The exact frontend/Target
and its product-visible access/retention policy still need owner selection.

Keep command validity, full-result retention, reuse guards/tombstones and local
draft retention separate. The owner's retained identity guard covers validity
plus skew/recovery grace and cannot end before result expiry. An expired command
cannot create a new effect after its tombstone is collected. A restored ledger's
missing receipt, or a generation restored in that same snapshot, does not prove
continuity. The [persistence owner][work-persistence] controls restore admission,
reconciliation, rebootstrap and measured storage/service budgets. Preserve the
sole pending copy and user drafts through that boundary; replication is not backup.

The first actual product acceptance must connect offline draft/admission,
continued editing, process restart/upgrade, lost response, one owner effect,
authorized observation and preservation of a newer draft. Add Work's exact
discriminators: masked clear versus absence, stale opaque ETag, original request
resolution, nonterminal Operation, expired validity and account/Target change.
Qualify the selected restore and deployment profile separately; this mapping
does not implement or qualify them.

[work-owner]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/domain/contexts/work-coordination/README.md
[work-tasks]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/scripts/orchestration-specs/fixtures/desktop-first-slice-v1/agentteams/work_coordination/v1/tasks.proto
[work-control]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/scripts/orchestration-specs/fixtures/desktop-first-slice-v1/agentteams/control/v1/control.proto
[work-admission]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/contracts/desktop-runtime-migration-admission-v1.md
[work-identity]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/decisions/0071-separate-request-id-and-routed-operation-identity.md
[work-sdk]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/architecture/sdk-and-transports.md
[work-iam]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/open-decisions/OD-012-identity-authorization-tenant-isolation.md
[work-readiness]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/architecture/implementation-readiness-gates.md
[work-persistence]: https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/architecture/persistence-boundary.md

### Optional central Identity composition

Identity is an authority for access evidence, not a Sync data owner or a
mandatory runtime dependency. The separate [D17a test profile](../plans/standalone-identity-qualification-plan.md)
uses the published Identity contracts and actual disposable provider/service.
Its reference access adapter gates both Notes feature calls and the receiver
under the same fixed actor. Capture the original ResolveSelf monotonic origin
and use the producer's status guard; workload observations never mint a new
human proof. Retain original queue identity through denied/expired access and
require a new explicit login for a new pin. No bearer, provider secret or
Identity account lifecycle is stored in the sync queue. A production consumer
still owns authenticated response transport, durable revocation and closure
floors, local principal binding/permissions, credential custody and actual
Host disconnection/rollout. Read exact installed service evidence before
claiming this test profile is supported; the standalone library does not
provide a production BFF.
