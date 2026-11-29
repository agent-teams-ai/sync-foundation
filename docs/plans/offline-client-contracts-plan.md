# Offline client contracts and usable reference Hosts

Status: owner-authorized contract-first follow-through, 2026-11-29. This plan
extends the completed private relational qualification; it does not reclassify
fixtures as product adoption or authorize public exposure of private source.
The owner asked to implement useful remaining Offline First behavior while
preserving the project vision, beginning with contracts, connection ergonomics
and user experience before additional functionality.

## 1. Outcome and accepted boundaries

Deliver an understandable, usable offline client integration over the existing
Sync Foundation artifact. A developer connects an owned feature through narrow
public ports; a user can save a draft, understand its current custody, reopen an
installed web application without network, resume after a supported update and
resolve or export retained work without accidentally repeating an unknown effect.

Current accepted source is Sync `fda8d8ae4c176ce08c06837b8eb2265bf1b0d4bc`.
Reviewed central guidance is
[`14a30449f4dc9736fd680b62aa3ea86567cc10e5`](https://github.com/agent-teams-ai/.github/tree/14a30449f4dc9736fd680b62aa3ea86567cc10e5):
[quality](https://github.com/agent-teams-ai/.github/blob/14a30449f4dc9736fd680b62aa3ea86567cc10e5/docs/engineering-quality-standard.md),
[vision](https://github.com/agent-teams-ai/.github/blob/14a30449f4dc9736fd680b62aa3ea86567cc10e5/docs/architecture/ecosystem-vision.md),
[first-contract acceptance](https://github.com/agent-teams-ai/.github/blob/14a30449f4dc9736fd680b62aa3ea86567cc10e5/docs/architecture/evolution-readiness.md#first-contracts-that-become-expensive-to-change)
and [Stack selection](https://github.com/agent-teams-ai/.github/blob/14a30449f4dc9736fd680b62aa3ea86567cc10e5/docs/technology-stack.md).
These observations do not update immutable FMS/CMS or dependency pins.

Keep one shared implementation of upload settlement and the upstream PowerSync
queue. Feature contracts own commands, queries, durable drafts, current access,
receipt/revision interpretation and user actions. Host composition owns storage,
scope, connection and cleanup. Rendering owns localized prose and controls.
The portable entry remains independent of Node, DOM, SQL, UI, Identity, GM and
development-time Foundation. No generic CRUD, universal entity, global error
enum, extra retry queue, cache engine, lifecycle manager or generated Sync wire API.

Universal SDK engineering is already the separate Engineering Foundation
workstream: embedded-library, service-client and native-binding profiles. Reuse
its actual public tooling and the admitted Stack; do not create a parallel SDK
generator, force every domain into a common protocol or claim native offline
support from generated network clients.

## 2. Consumer selection and practical scope

The current Orchestrator
[`88e3d6081055b3d16b0369197729adab2fa2867d`](https://github.com/agent-teams-ai/agent-teams-orchestrator/tree/88e3d6081055b3d16b0369197729adab2fa2867d)
has scoped sandbox/local-host implementations, but no materialized Task command
receiver. Its [Work Coordination dossier](https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/88e3d6081055b3d16b0369197729adab2fa2867d/docs/domain/contexts/work-coordination/README.md)
owns metadata command/receipt/ETag/Operation boundaries, a named future adoption
seam. Orchestrator stays headless; a future frontend owns its local draft,
projection mapping and UI. Platform
[`7b3b271ed33c6c477470d4358797af64fd1e4a57`](https://github.com/agent-teams-ai/agent-teams-platform/tree/7b3b271ed33c6c477470d4358797af64fd1e4a57)
has a different managed admission feature, not a suitable offline user-write owner.

Legacy Desktop is reference-only for this greenfield work. Its custom-template
contracts provide useful evidence for retained conflict input, unresolved writes,
partial reads and unavailable storage; they do not authorize changing its active
migration, database authority or dependency graph.

Apply the accepted foundation-first route: independently wired note and template
reference Hosts, with real durable stores and the exact packed SDK. Improve their
actual contracts and runnable onboarding rather than invent a product to claim
adoption. Record the Orchestrator mapping as planned. Broad Task implementation,
production Identity integration and product rollout require the selected owner's
materialized contract and existing readiness gates; they remain distinct outcomes.

### Compared delivery shapes

Estimates are incremental handwritten production/integration (P) and tests/fixtures
(T); exclude docs, generated bundles, dependencies and a new product backend.
Engineer-days assume one experienced engineer, existing services and focused
review, not a delivery promise. U = fitness confidence, N = expected reliability
within the named scope, C = implementation/maintenance complexity (higher worse).

| Option | Concrete boundary and tradeoff | P / T LOC | Engineer-days | U / N / C |
| --- | --- | --- | --- | --- |
| A: contract-first reference Hosts, selected | Existing neutral SDK plus owner-local headless APIs, production-built web assets and real native recovery; independently qualifies useful foundation before product materialization | 700–1,300 / 600–1,200 | 4–8 | 9 / 8 / 5 |
| B: adopt in materialized Task product | Real metadata-draft feature through existing Orchestrator facade; strongest product evidence, but the required owner receiver/UI are not yet implemented and broad implementation gates remain separate | 900–1,800 / 900–1,600 for integration only | 6–12 after product prerequisites | 7 / 8 / 7 |
| C: direct local-only client first | Small no-sync feature using the existing portable route; useful fully local evidence but leaves selected multi-device/browser update behavior unaddressed | 200–450 / 250–500 | 2–4 | 7 / 8 / 3 |

Select A within this authorized foundation follow-through and retain C's existing
independent local discriminator. B remains the explicit later owner adoption gate.
Estimate confidence is 6/10 until production-built PowerSync worker/WASM packaging
and the current PWA dependency closure are exercised. An all-purpose SyncClient
that owns domains, auth, query caches and storage is rejected by accepted ownership,
so it is not presented as a credible fourth alternative.

The implemented candidate's measured source delta is larger than the initial
reference-Host estimate: approximately 2,050 net physical TypeScript/HTML lines
for the two feature implementations, browser Host, renderer and build adapter,
930 for behavioral journeys, 26 for public SDK source and 16 for the packed
qualification runner. These are `git diff --numstat` net counts against the
accepted base, excluding docs, dependency locks, generated output and upstream
patches. They include complete reference feature behavior, not merely SDK wiring.
The additional code stays with the actual feature/Host owners; the shared SDK
change remains its small typed structural refusal. This is the measured cost
of the selected two-consumer/browser profile, not a required implementation size
for each future consumer or a reason to introduce a generic feature framework.

## 3. Contracts before implementation

The concrete [client contract record](../integration/offline-client-contracts.md)
is the D0 review artifact. It defines distinct note/template TypeScript shapes,
scope/access and lifetime, repeated-call semantics and the SDK-owned refusal.
After review and plan delivery, materialize these as strictly compiled source
contracts before implementing the use cases. That source then becomes the
authority; keep this record as explanation and navigation, not a second schema.

### SDK-owned refusal

Replace the adapter's unstructured unsupported-transaction exception with a
public, owner-scoped typed reason for this same existing refusal. Expose only
safe structural facts, such as unexpected transaction cardinality, operation,
table mismatch or missing payload; never disclose payload/credentials. Unknown
transactions remain in the sole native queue and are never submitted/completed.
Typed classification is not permission to discard, retry with a new ID or change
the queue. Both independent consumers exercise the public export. No universal
domain error taxonomy or retry framework is introduced.

### Feature-owned headless API

Materialize the smallest note/template client contracts in their reference Hosts.
The concrete domains may have different commands and outcome models; similar
method names alone do not justify one generic model.

- Read/watch exposes the feature's local projection and recoverable work through
  its own typed view. Native reactive queries own observation; no duplicate bus
  or cache. Unavailable/corrupt storage never becomes a successful empty result.
- Save draft acknowledges only a completed durable local write. Preserve its
  revision and base server revision; expected draft revision rejects late
  autosave. Capacity or unsupported-command refusal
  must not discard an already saved draft.
- Submit a selected draft revision atomically admits one immutable command and
  its original request identity into the existing native queue. A later edit is
  a distinct durable draft. Do not mutate the in-flight payload or infer an owner
  Operation identity from the request ID.
- Persist the selected draft revision to original admission identity mapping in
  the feature's existing draft/receipt custody, atomically with queue admission.
  Double-click, lost local response and reopen repeat that same admission, even
  if its native queue entry already settled. A stale revision with no retained
  mapping refuses; it never silently creates a new request. This is not a second
  queue or global idempotency registry.
- Show draft, pending/unknown command, terminal receipt and observed projection
  as independent facts. A newer draft can coexist with an older pending command;
  a queue being empty is not proof of observed server state.
- A receipt binds its original draft/command revision and accepted owner revision.
  Authorized observation of that revision or a later one can release only that
  command's overlay. It must preserve a newer draft. Missing rows from an
  incomplete projection do not establish deletion.
- Owner-scoped reasons and typed safe parameters are separate from localized
  prose. Actions such as inspect, continue editing, export, explicit conflict
  resolution and supported resume follow actual current authorization. No
  parsing exception sentences or blind retry after unknown effects.
- Readable draft export carries user content and explicit format information;
  it carries no credentials, authority or executable continuation. No universal
  import/archive system is added.

### Host and access lifecycle

Use an explicit selected scope and acquired/borrowed resource lifetime. A host
holds one uploader for its account/Target store, fences old callbacks, seals new
work before close/switch and preserves the old queue. Closing this facade does
not silently erase user data or close borrowed resources. UI wait cancellation
does not cancel an already admitted remote command.

Reference TEST access exercises expiry/refresh and account switching through
real receiver verification. Scope is captured at Host open; an explicit owner
access port supplies its known expiry/revocation state. The cooperative Host uses
the system clock, with a controlled clock boundary for the expiry test. Known
local expiry/revocation stops protected read/watch/export and new admission;
refresh cannot rebind pending work to another actor/Target. Reconnect revalidates
the current actor at the receiver. Unknown remote revocation cannot instantly
erase or revoke a disconnected copy. This is neither production Identity
integration nor protection against a malicious device owner.
Fully Local's existing direct path remains independent of remote Identity/sync.

## 4. Developer and user journeys

Developer onboarding uses actual compiled exports and executable examples:
choose the direct or sync profile, supply the feature owner ports and explicit
scope, assemble with ordinary factory or the existing optional GM group, observe
the feature, save/submit, and close. The renderer never imports SQL or PowerSync
types. Document which setup belongs to the owner and which is reusable; measure
handwritten integration LOC after implementation instead of claiming a target.

The web reference UI is small and accessible: labeled text fields, visible save
status, pending/unknown/conflict explanations, explicit send/resolve/export,
and clear account/connection state. Preserve focus and unsent text. Do not hide
errors behind a global offline banner or use navigator.onLine as proof of sync.
Do not add a UI toolkit, React requirement, renderer SDK or design-system work.

For installed-web offline startup, use the existing Vite build with a qualified
upstream PWA precache integration. Include emitted shell, worker and WASM assets;
exclude credential/command responses from service-worker caches. PowerSync alone
owns upload retries. Keep a finite precache budget and reject missing critical
assets. First-ever delivery still requires installation; a fresh uninstalled URL
is not promised to work without network.

Use a prompted update after durable local save, sealed admission and owned
uploader disconnect/callback fencing, not forced reload. Do not wait for remote
queue drain: pending or uncertain work remains durable in the same scope/store.
Qualify two actual built app versions in the same persistent browser profile:
version 1 stores the durable draft and admission mapping; version 2 adds an
explicitly supported nullable draft annotation field and preserves the original
command format/identity. The reader admits only its declared versions; unknown
future versions refuse authoring while authorized read/export remains possible.
Record both built output/precache identities in the existing evidence artifact.
An unsupported stored version remains recoverable and visible;
do not delete a FIFO head to make tests green. Retain original command identity
across supported migration and ambiguous remote acceptance.

## 5. Delivery sequence and acceptance

| Stage | Required output | Acceptance |
| --- | --- | --- |
| D0 | This plan, linked concrete client-contract shapes, source/ownership comparison and independent critique | At least two substantive review rounds; record fixes before implementation |
| D1 | Typed SDK refusal, feature-owned headless contracts and runnable composition | Both installed independent consumers use exact public exports; no optional dependency leaks |
| D2 | Durable draft/admission/receipt/observation UX, readable recovery | Continued editing with pending work; capacity/conflict/unknown result preserve input and identity |
| D3 | Production-built offline shell, scope lifecycle and supported app update | Cold reopen stays offline; actual v1→v2 build transition retains draft/queue; current-access and account isolation |
| D4 | Bounded storage/recovery and operational guidance | Failed durable write never reports saved; explicit supported limits and recovery actions; no fleet/SLA or eviction-survival claim |
| D5 | Exact packed native/service/browser qualification, review and normal delivery | Required gates pass on reviewed head, independent APPROVED, merge and resulting-main evidence |

Use a few connected journeys rather than a test per helper:

1. Durable authoring: edit and save while disconnected; admit one command; edit
   again; terminate the whole Chromium process. Launch a new Chromium with the
   same userDataDir and offline=true before first navigation; reopen the built
   app and DB without network fallback, then perform another durable save.
   Repeat the first draft's submit after a lost local response; compare the
   original identity. Reconnect with a deliberately lost server ACK and verify
   one owner effect, the expected projection and preservation of the newer draft
   after settlement and another reopen.
2. Conflict/access: two independent clients conflict; retained input remains
   actionable; account switch with pending work cannot rebind it; expired or
   locally known expiry/revocation stops protected facade access. A remote
   revocation unknown while offline is enforced by the receiver on reconnect;
   no instantaneous remote erasure of disconnected data is claimed.
3. App evolution: build and use v1, retain pending work, activate supported v2,
   cold reopen offline, then settle the original command. Unknown future shape
   refuses safely while authorized read/export/close remain usable.
4. Capacity/storage: saturate the existing admitted queue, continue saving a
   bounded draft, refuse excess admission without loss. Reference notes admit at
   most eight live drafts of 256 UTF-16 code units; update of an existing draft
   remains usable at capacity. Exercise a real SQLite rejected write/transaction
   with the facade still open (for example an actual read-only storage setting),
   retain previously committed bytes and return no saved result. Verify atomic
   rollback of failed admission. Closed-store rejection is a separate lifecycle
   control; neither case claims physical quota/eviction recovery.
5. Independent installation: unchanged exact SDK archive in separately wired
   native and browser Hosts; keep direct no-service route, GM conformance and
   existing finite LMU tests. No inferred mobile/multi-tab/runtime qualification.

Use the existing pnpm/Stack/Foundation native routes and installed-artifact gate.
Select new dependencies through official stable metadata and lock normally;
preserve strict TypeScript >=7.0.2 and existing eligible compiler authority.
No green result from missing browser/services, disabled checks, altered auth
or skipped assertions. New fixture files are included in artifact input hashes.

## 6. Explicit limits and production handoff

The accepted [D6 retention/recovery plan](offline-retention-recovery-plan.md)
owns the bounded TEST implementation in PR #6: retained original outcomes,
separate command/result/guard horizons, and conservative custody after an actual
authority restore. Its exact committed-head qualification, normal merge and
resulting-main evidence remain delivery gates. Independent continuity,
projection rebootstrap and the production handoffs below remain distinct.

This stage must distinguish implementation, exact fixture qualification and
actual product adoption. Production deployment needs the selected product's
receiver/IAM, storage and service credentials, backup/restore, retention and
capacity policy, its existing admission and runtime gates. These cannot be
substituted with TEST identities or a renamed fixture. Keep each outstanding
product prerequisite in the adoption guide after completing independent work.

D5 delivers the original durable authoring baseline; D6 extends its bounded
retention and recovery qualification. The accepted current phase is the Sync
library, architecture/contracts, connection and usage UX, independent reference
Hosts and their end-to-end delivery. It requires exact-head checks, review,
normal merge and resulting-main qualification. Public npm publication was
accepted as a later milestone and does not block this private/reference phase.
Materializing an unselected product or deploying production is a distinct scope.

The following subsequent outcomes remain tracked before their corresponding
product or release claim. Their absence does not turn the current reference
qualification into a missing-credentials or owner-decision blocker.

| Subsequent outcome | Owner and current status | Required next concrete step |
| --- | --- | --- |
| Real product adoption | Future frontend + Orchestrator Work Coordination; planned candidate only | Owner selects exact frontend/metadata slice before broad greenfield expansion; materialize the accepted receiver and pass its existing readiness gates |
| Production auth and cached-access policy | Selected product + Identity/authority integration; TEST-only here | Bind actual credential lifecycle, account/Target scope, expiry and receiver authorization; run that product's E2E |
| Long offline/retention/server restore | Actual command/receipt owner; not qualified by one payload migration | Choose retained command/replay-guard/tombstone horizons and restore/rebootstrap policy; prove pending user work recovery without recreating effects |
| Production storage/service operations | Product deployment owner; not deployed here | Configure real service/storage, backup/restore and measured budgets; qualify selected runtime and production admission |
| Public package release | Sync release owner, existing issue #2 | Review public exposure, names/version and registry/provenance route; external exact-package install and consumer migration |

Public npm release remains [issue #2](https://github.com/agent-teams-ai/sync-foundation/issues/2)
with its reviewed public exposure/package/registry gate. A private exact artifact
supports this implementation and developer onboarding. No public publication,
production deployment, legacy migration, native/mobile expansion, multi-tab
writer support, CRDT, attachments or new shared claims/quotas are implied.

## 7. Review record

Round 1 was independent review by `sdk_contracts_first`, `offline_delivery_review`
and `select_real_consumer`. All requested changes: concrete D0 contracts,
durable repeated local admission identity, newer-draft preservation after
settlement, precise observation/access rules, full process offline restart,
update without remote drain, real rejected durable commit and explicit remaining
product outcomes. These corrections are incorporated above and in the contract
record. Round 2: all three independent reviewers returned APPROVED for the
corrected plan (`5526c68009f36611bf68549f95955517f6cc1fae64581455149e64d07a3a102f`)
and contract record (`3f7515aebfca3ae7c0220036a7424a5bfc163b5d843c844a9cec613fafb4a52f`).
Those hashes identify the reviewed content before this evidence-only update.
No blocking planning findings remain. Planning review is not executed E2E.
