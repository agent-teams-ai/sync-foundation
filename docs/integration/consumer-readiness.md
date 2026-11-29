# Consumer readiness — use the architecture now

Status: integration guidance; not a product ADR or adoption claim.
[Initial implementation plan](../plans/initial-implementation-plan.md) owns
the library implementation. Product feature owners remain authoritative.
These requirements are for applicable durable features, not every helper.

## Design now, before the library is published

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
The existing private SDK has an installed-artifact qualification route. Its
[offline client extension](offline-client-quickstart.md) supplies concrete
reference authoring/Host contracts; read its current exact-head evidence before
adoption. Select the actual retained archive instead of an unpublished package
name. Do not implement an independent generic sync engine, modify accepted ADRs
or block unrelated development while an additional profile is being qualified.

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

After the library's P1/P2 gates and reviewed owner acceptance, use the exact
built/packed private artifact with digest, peer/runtime closure and frozen
consumer lock. For local development use the existing Foundation local
link/pack route where supported; validate ordinary isolated install as well.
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

The public 0.x release remains a tracked follow-up after qualification.
Move each consumer to an exact published pin via a reviewed migration, then
remove temporary artifact wiring. No publication or product adoption is
claimed by this guide.

The [remaining-outcome table](../plans/offline-client-contracts-plan.md#6-explicit-limits-and-production-handoff)
keeps product adoption, production Identity/cached-access policy, long-offline
retention and server restore, storage/service operations and public release
separate. Completing the two reference Hosts does not complete those outcomes.
Legacy Desktop is reference-only for this greenfield increment.
