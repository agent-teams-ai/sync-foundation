# Relational SDK and offline client qualification

## Released 0.3.0 and exact-main qualification (2026-12-13)

The installed SDK release `@agent-teams/sync-foundation@0.3.0` was published
from [`b0374e4`](https://github.com/agent-teams-ai/sync-foundation/commit/b0374e4eae27228f2b083497edc729ac8e62fa39).
The [resulting-main run 49162898882](https://github.com/agent-teams-ai/sync-foundation/actions/runs/49162898882)
and [explicit release run 49163776553](https://github.com/agent-teams-ai/sync-foundation/actions/runs/49163776553) passed their six
functional jobs: native/service/Chromium, direct no-WAN, portable Windows x64,
portable macOS ARM64, real Identity consumer and packaged Linux x64 Electron.
Repository admission and all three CodeQL analyses passed on the release source.
The manual release job also verified registry integrity, fresh independent npm
installation/import and signed SLSA provenance. The first publish succeeded;
the attestation endpoint initially returned 404 during propagation, and attempt 2
verified the existing immutable version without publishing it again.

The SDK tarball is 11,305 bytes, SHA-256
`47d08019787f9304dd5629a1135aa37d9a03d775001bc530a8ff2bb31096e4c8`.
The five SDK tarballs in the independently downloaded main/release execution
archives (native, no-WAN and main Identity) are byte-identical. All eight
resulting-main ZIP artifacts, including both SPDX inventories, plus the two
release-run SDK ZIPs, passed independent SHA-256 and CRC checks. See the
[release artifacts](https://github.com/agent-teams-ai/sync-foundation/actions/runs/49163776553#artifacts) and
[main execution artifacts](https://github.com/agent-teams-ai/sync-foundation/actions/runs/49162898882#artifacts).
The historical 0.2.0 release remains separately verified in
[issue #2](https://github.com/agent-teams-ai/sync-foundation/issues/2).

| Profile | Executed result on the release source |
| --- | --- |
| D13 mixed-feature native FIFO | Notes and Template feature-owned admission, lost-response retention and original queue drain. |
| D14 shared Chromium writers | Two pages in one persistent profile, stale draft refusal, provider handoff and cold offline reopen. |
| D15 schema and restore | Real SQLite v1/v2/v1/v2 rollback; actual PG archive restore, unknown original held, matching receipt reconciled without new effects. |
| D16 direct custody | Native SQLite SIGKILL after commit, one owner effect/receipt, original retained, newer draft preserved and unknown continuity held. |
| D17a Identity | Actual Keycloak/Identity/PostgreSQL/SQLite, natural lease expiry, explicit fresh login, revoked and different actor refusal. |
| D17b desktop | Windows/macOS installed portable Node/SQLite; separately, packaged sandboxed Linux x64 Electron with two clean native exits, real service outage, retained draft, original receipt binding and profile/origin refusals. |

This does not qualify native Windows/macOS Electron, native Android/iOS,
production Identity/BFF or installers, arbitrary schema migrations, automatic
replay after unknown owner restore, or actual product adoption. Do not infer
those profiles from portable SDK, Chromium or Linux Electron evidence.

The first private relational profile was delivered in
[PR #1](https://github.com/agent-teams-ai/sync-foundation/pull/1).
[PR #5](https://github.com/agent-teams-ai/sync-foundation/pull/5) extends it with
feature-owned headless clients, durable authoring and a production-built offline
web reference. Its [plan](../plans/offline-client-contracts-plan.md) and
[quickstart](offline-client-quickstart.md) define the bounded candidate.
Current-source execution and independent review remain required; the earlier
profile's successful runs do not qualify the new implementation.

[PR #6](https://github.com/agent-teams-ai/sync-foundation/pull/6) adds the explicit
[D6 owner recovery profile](../plans/offline-retention-recovery-plan.md) and
private release preparation. Its source contracts were committed before the
dependent implementation. The PR5 evidence remains evidence of that delivered
profile; D6 requires its own current-source execution and independent review.

This profile qualifies an embedded library and disposable Hosts. Product adoption,
production operations and [public npm release](https://github.com/agent-teams-ai/sync-foundation/issues/2)
are separate milestones. Read current exact-head CI results before claiming a
successful qualification; a committed test is not its execution result.
The [D12 plan](../plans/standalone-developer-experience-plan.md) owns the current
standalone developer journey. Its baseline is the merged [D11 delivery](https://github.com/agent-teams-ai/sync-foundation/pull/23#issuecomment-7626396038)
at `b573e072e989b25713e0200ce698c70b60406467`. The historical runs below qualify
their own revisions; a later candidate requires its own execution and artifacts.

## Runnable routes

Use the exact Node and pnpm versions in `.node-version` and `package.json`.
Install the frozen lock, then run `pnpm build`. The Stack-owned strict compiler
checks fixtures and tools as well as the library; no runtime compiler or
Foundation dependency enters the portable package.

| Command | Boundary exercised |
| --- | --- |
| `pnpm check:static` | Tool metadata, dev-only/registry checks, FMS/CMS, source coverage, strict TypeScript, typed lint and full Foundation checks |
| `pnpm test:process` | Real finite command completion, exact environment, nonzero-exit rejection and binary Git observation without changing the live candidate index |
| `pnpm test` | Portable settlement ordering, real SQLite queue/reopen, SIGKILL recovery, Notes durable draft/admission/access journeys, independent SQLite Template authoring and finite LMU join |
| `pnpm test:packed` | Private contract-only archive and public SDK archive; contract-only and SDK-only consumers, unchanged registry graph, strict installed fixture compilation and the native journeys |
| `pnpm test:packed:services` | The same installed SDK with actual PostgreSQL/PowerSync and Chromium |
| `pnpm test:release` | Official Changesets status/version on the actual four workspace manifests, independent full candidate readback and an unplanned-export rejection; no publication |
| `pnpm test:release-workflow` | Publication-gate and provenance positive/negative controls; no registry write |
| `pnpm check` / `pnpm sdk:check` | Build, complete static/process/native gates, installed PostgreSQL/PowerSync and Chromium journeys, Changesets and release-workflow qualification |
| `pnpm test:replication` / `pnpm test:browser` | Direct fixture diagnostic routes; the full gate runs these against the installed archive |
| `node tools/check-packed.ts --direct-no-wan` | Installed direct owner journey inside Linux network isolation; requires the exact Unix-socket PostgreSQL and environment prepared by the workflow |

The full gate requires the disposable services in `fixtures/powersync-node/compose.yaml`,
the exact service image and test JWT key configured by
`.github/workflows/powersync-qualification.yml`, and its pinned Playwright
Chromium. The workflow runs on the exact PR head and on resulting `main` pushes.
Missing services or browser are not successful skips. The browser profile now
builds two real application versions and installs the first shell, database
worker and WASM online. It then terminates the entire Chromium process and
launches a new persistent context with network disabled before navigation.
The same installed origin/profile must load its precached assets, reopen OPFS,
read the retained draft and perform another durable save without an online
asset warmup. First-ever installation still requires network. Credential and
command responses are excluded from service-worker caching; PowerSync retains
sole upload/retry ownership.

The prompted v1-to-v2 update seals the old Host after local save and preserves
pending commands without waiting for remote queue drain. The second build adds
the supported nullable draft annotation field; the original command identity
and newer draft survive the update and another offline process restart. Both
build/precache identities and the completed browser journeys are retained in
the qualification artifact. This supersedes PR #1's online-asset browser setup;
it does not extend qualification to uninstalled URLs or arbitrary migrations.

## Independent expected results

| Journey | Required observation |
| --- | --- |
| Local durability | The native SQLite queue retains the immutable command across reopen and real SIGKILL; interruption after a durable receipt but before queue completion still applies the original command once |
| Durable authoring | Expected draft revision refuses late saves; repeated admission returns its original identity after lost local response, settlement and reopen; D1 settlement preserves a newer D2 draft |
| Truthful observation | Durable draft, native pending work, receipt and projection remain distinct; queue completion alone updates available actions even while the network client is disconnected |
| Bounded admission | Eight native pending commands, one per resource and 256 UTF-16 title code units; refusal preserves admitted bytes, and close/reopen/drain remain usable at capacity |
| Saved versions | The known unversioned payload opens with the versioned schema; an unsupported future version refuses before submission and retains its original draft and queue entry |
| Rejected local write | Real SQLite query-only/transaction rejection never reports a successful save or admission; previously committed input and the unsaved editor buffer remain distinguishable |
| Remote acceptance | One PostgreSQL transaction persists the mutation and original request receipt; a deliberately lost acknowledgement causes a retry, never a second mutation |
| Conflict and identity | Changed payload under the same request ID is rejected; stale revision retains the conflict draft; a following independent command still completes |
| Scope and deletion | A disconnected write cannot regain revoked row ownership or resurrect deletion; foreign projections are absent |
| Browser account switch | Two account stores in one browser partition keep projections, receipts and pending queues separate; only the original account uploads its retained intent |
| Cached access | Known expiry/revocation blocks read/watch/export and authoring; a receiver 401/403 also invalidates the persisted lease, including failed opening; transport failure alone does not invent a revocation |
| Installed web startup and update | Whole-process offline restart loads precached shell/worker/WASM; the actual prompted v1-to-v2 build transition preserves the saved draft and original pending identity |
| Failed native closure | A real public PowerSync closing listener rejects; the old scope stays sealed, explicit UI retry releases the database, and offline reopen preserves the exact draft and queued command |
| Independent reuse | The note and separately authored template Hosts import the same installed SDK public exports; real GM admission rejects missing providers and incompatible contract revisions |
| Finite replacement | New calls select B while A remains retained; A's continuation stays on A and its stale write is refused; B settles the same queue once; exact-instance cleanup preserves B and borrowed durable state |

The template Host uses a separately owned SQLite command authority, while the
note Host uses PostgreSQL and actual PowerSync replication. Two replicas of the
note Host alone are not the independent-library-consumer evidence.

Notes admits eight live drafts and eight pending commands. Its settled
admission/receipt mappings are retained without a production retention bound;
those two capacity limits must not be described as bounded lifetime storage.
Template admits one mutable draft and eight retained creations. The legacy
reference profile does not qualify physical quota exhaustion, eviction recovery,
long-offline retention, server restore or a production identity provider. D6's
separate gate below has a narrower, explicit restore claim.
Unknown remote revocation cannot immediately revoke a disconnected copy.
Protected recovery uses the Host's current known access decision.

## Bounded owner retention and restore gate

The [real restore journey](../../fixtures/powersync-node/retention-restore.test.ts)
runs within `test:replication` against the installed SDK. It creates two isolated
databases in the pinned PostgreSQL service, obtains the actual fixture schema
with `pg_dump`, and restores a genuine custom-format engine archive with
`pg_restore`. It does not copy rows to simulate restore. The original owner and
pool stop before the same Target opens on the restored store.

- A real accepted command loses its HTTP response while its immutable native
  queue entry and a newer draft remain saved.
- Original validity ends at D. Full result disclosure ends at R even before GC;
  the compact fingerprint remains until G. Changing an old deadline conflicts
  while its guard exists; the exact expired original cannot create a new effect
  after collection. A distinct command can use a renewed window.
- Restored history omits the accepted command. A new incarnation starts with
  admission closed, while the clock is still before the original D. Both client
  and direct receiver attempts preserve the unknown head without a fresh effect.
  Authorized D3 drafting and export remain usable.
- A separate authentic receipt survives the snapshot and is readable under
  closed admission. Its fully bound local copy can complete the original head
  without bearer or network. Sticky hold survives the empty FIFO and reopen.
- Cold-open admission within a consistent last-known window uses unchanged
  metadata without owner queries. Current denial removes protected read/export
  while preserving saved queue bytes.

`retention-restore.json` binds actual PG server/tool versions, snapshot digest,
D/R/G, source revision and asserted outcomes. `notes-before-command.dump` is the
matching disposable TEST snapshot. A's production-built Chromium journey uses
an actual fresh profile, isolated owner and explicit historical projection setup.
Legacy service/PWA journeys retain real replication qualification. A additionally
injects a real SQLite read-only failure: unsaved hold prevents graceful closure;
after storage repair an explicit close retry persists it before reopening.

D6 does not qualify restored PowerSync replication, projection rebootstrap,
independent continuity authority, automatic unknown-effect reconciliation,
production retention/IAM, physical quota exhaustion, full-machine backup or
hostile local storage. Forced process loss while every write of a new hold is
rejected is separate from the tested graceful-close guarantee.

## D7 reproducible reference flow extension

[The D7 plan](../plans/offline-reference-flows-plan.md) adds independent offline
editors and an observer, a saturated eight-command burst with cold reopen and
bounded drain, an actual fresh scoped stream from restored PostgreSQL using a
separate disposable pinned PowerSync service, two independent Chromium
editors resolving a real conflict through the reference UI, and a separate
Chromium origin quota/clear journey with actual OPFS refusal and explicit
exported-draft recovery. The original D6
unknown queue is not rebound; its exact custody and held state are checked
again after the fresh projection converges. This qualifies a clean read-only
projection bootstrap, not automatic continuation of old replicas or unknown
commands after server restore. The original `restoredReplicationQualified: false`
D6 receipt remains specific to its older held-store guarantee.

The existing `test:replication` and `test:browser` scripts run the additions
against the same packed artifact. Retain the separate scenario JSON receipts,
including measured timings (not an SLA), source SHA and matching PG snapshot
digest. The restored projection sidecar uses loopback port 18080 and isolated
fixture-owned PG storage; it must stop before the associated databases are
removed. A successful build alone does not qualify any of these flows. Inspect
the exact D7 run and resulting-main artifacts before changing qualification
claims. No real product, production IAM, automatic physical storage eviction or public
release is represented by the fixtures. The controlled origin quota and clear
route is not a claim of device-disk exhaustion or recovery of erased data
without an export.

## D8 direct owner and cached reader reference

The private `NotesReader` contract is shared by the existing cached feature and
the direct PostgreSQL adapter. It covers reads and current-state observation;
drafting, durable client queues and conflict UI remain with the owning feature.
An owner result is `snapshot-at-read`, a cached result is
`replication-unconfirmed`, and denied or failed access is explicitly unavailable.
The direct watcher establishes LISTEN before its first authorized snapshot,
treats NOTIFY as an invalidation hint and rechecks access after every database
await. A lost listener requires explicit close/reopen; no reconnect scheduler or
durable notification log is implied.

Four additional real service journeys exercise owner reads and notifications,
the public `settleUpload` path after a lost acknowledgement, shared cached/direct
observation during disconnection and catch-up, access revocation while a SELECT
is blocked by an actual PostgreSQL table lock, and cleanup retry/reentrancy using
two acquired PostgreSQL connections. The original request is replayed unchanged
and its existing transactional owner receipt is confirmed before completion.
This is owner receipt custody, not an independently durable direct client.

The workflow's separate `direct-local-no-wan` job starts the pinned PostgreSQL
image with Docker networking disabled and only a mounted Unix socket. The packed
runner installs the exact two archives into an independent Host before starting
a fresh Node worker in a network namespace containing only loopback and no
default route. The worker rejects PowerSync, SQLite and Foundation imports and
runs the actual owner command/read/watch journey. Runtime WAN independence is
tested after installation; downloading dependencies and native installation are
separate. This Linux case does not qualify desktop installers or all operating
systems.

The separate artifact retains `linux-direct-no-wan.json`,
`linux-network-isolation.json`, both archives and `installed-hosts.json` with
`directNoWan: true`. The ordinary native artifact records
`serviceAndChromium: true` and the four added service journeys. Each binds the
exact tested source revision. Inspect both jobs and artifacts before claiming
this source passed; merely adding the cases is not qualification.

## D9 standalone completion

The [standalone plan](../plans/standalone-sdk-completion-plan.md) extends the
existing installed direct journey, both in the service route and Linux no-WAN
worker. The new `direct-owner-restart-reopen.json` receipt records same-owner
HTTP Host close/reopen over the retained PostgreSQL database, durable original
receipt after two lost responses, invalid previous session, actual connection
loss, explicit listener reopen at the latest revision, natural lease expiry
and callback fencing. This does not represent a database-server restart,
independent durable direct-client storage or an automatic reconnect scheduler.

The public SDK-only consumer uses the staged packer to remove the source-only
private contracts workspace edge from every dependency field in the published
manifest. It then performs actual npm install from the exact tarball, offline
npm ci and strict compilation of the portable root and contracts. It executes
the portable owner/receipt fixture, compares dist bytes, and refuses an
installed private contract package. The separate pnpm installs and service
Hosts are retained. At the D9 checkpoint, the 0.2.0 source candidate was not
yet published; the later release is recorded above. The publication workflow requires both full native and isolated direct jobs,
all applicable exact-SHA CodeQL analyses and explicit matching version approval.

## D11 callback, opening and setup boundaries

[D11](../plans/offline-sdk-boundary-completion-plan.md) checks the public
adapter with ordinary options methods, preserving their receiver for submission
and credential fetching. Portable settlement captures the supplied command value
once before awaiting submission and passes that same value to receipt persistence.
It does not clone or freeze the owner's payload. The native queued-command
journey and independent installed consumers exercise these boundaries.

The browser regression fails opening after acquiring the native database, then
uses an actual PowerSync closing listener to reject cleanup. The sealed Host
must retain the database, refuse both opening routes and let explicit close
retry the remaining cleanup. A new scope may open only after that native database
is successfully closed. This extends the existing Chromium journey; source
presence is not evidence that the changed candidate passed it.

`installed-hosts.json.sdkOnlyConsumerSetup` records the automated isolated SDK
consumer's initial install, frozen offline reinstall, verification/execution and
total elapsed milliseconds, with npm/Node versions, platform and architecture.
The first installation uses a fresh directory and the local SDK tarball, omits
optional peers and permits network access; the package cache is not cleared.
`npm ci --offline` then reuses the unchanged lock. Strict public root/contracts
compilation uses the existing workspace Stack installation, followed by dependency
closure checks and actual portable SQLite execution. These timings exclude
toolchain installation, service provisioning and archive building. They are
automation observations under recorded cache conditions, not human onboarding
time, cold-cache benchmarks or latency guarantees. Source/archive identities in
the same receipt bind the measurement to its qualified candidate.

## D12 standalone frontend/backend journey

The canonical [first-app walkthrough](offline-client-quickstart.md) is the
document-origin consumer route. Its exported README derives from that guide;
its local AGENTS file maps application owners and consumer commands. The export
must contain the observed runtime source closure, exact public SDK archive,
native lock and required patches. Typechecking/building/running must work in the
new directory without private contracts, workspace links, SDK source imports or
an implicit workspace compiler. The app and browser journey use the same normal
setup, idempotent seed, foreground start and cleanup entrypoints.

Acceptance requires the normal UI to open the printed owner/session/note,
save and admit an offline edit, survive whole-process browser restart on the
same persistent profile, then reconnect and observe the original command's
receipt and owner effect. The test must not bootstrap through private browser
helpers, inject creator provenance or seed the first note itself. Normal app
restart must retain existing edits/receipts; service stop preserves its volume.
This first-app profile is the stable full-stream command/receipt reference;
the existing stronger retention/restore journeys remain separate required tests.

D12 evidence must bind source revision, SDK/archive identity, native lock and
exported source inventory to the executed commands and outcomes. Record actual
automated preparation, installation, build and service readiness with
cache/image/network/toolchain conditions. `applicationStartMs` measures the first
foreground launch to readiness; `initialBrowserReadyMs` measures Chromium launch
to the visible initial note and prepared offline shell. `offlineCommitMs` measures
the subsequent offline edit, cold reopen, reconnect and confirmed owner outcome.
The overall journey additionally includes refusal and service-restart checks;
do not present that aggregate as time to the first browser result.
Keep the earlier `sdkOnlyConsumerSetup` portable-install timing separate. Neither
measurement is human onboarding time or a cold-machine/production latency claim.

For maintainability, report application/domain code, Host/UI, SDK wiring,
tooling/config and tests separately using an explicit file inventory. Distinguish
whole source footprint, changed/moved lines and generated export copies. An
existing Notes implementation is not a measured cost for a new feature.

Read [PR #24](https://github.com/agent-teams-ai/sync-foundation/pull/24)'s final
delivery comment, completed checks and retained `notes-example.tgz`,
`notes-example.json` and `standalone-browser.json` for the actual D12 source,
normal-command outcomes and measured phases. The
[owning plan](../plans/standalone-developer-experience-plan.md) records scope and
historical failed checkpoints. Earlier D11 results qualify their own source;
neither this acceptance description nor an artifact's mere existence is a PASS.

## Private release preparation gate

The [release qualification Host](../../tools/check-release.ts) uses the official
Changesets CLI and public Release Checks package. It copies the actual four
workspace manifests (public SDK, private contracts package, private fixture and
private root workspace) and native workspace inputs into isolated disposable Git,
captures the plan before versioning, then independently observes candidate paths,
manifests and modes. A deliberately added SDK export must be rejected against the
unchanged expectation. Changelog content has a separate owner check.

`release-qualification.json` binds source bytes, engine files, plan and positive
and negative results. CI requires a clean checkout at the declared source SHA;
local dirty evidence says so. The SDK SPDX inventories the public implementation
archive and verifies its npm component; the private contract qualification archive
is separately hashed in the installed-host receipt. The source/build SPDX remains
a separate subject. Inspect actual artifacts and workflow duration before claiming success. This gate does not select a public name,
license, source exposure or publication.

## Executed D6 source record

Runtime source `4b5a9840808a287b22cd060a1e3ac9d7c9974afe` passed
[full run 46266366712](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46266366712),
including all static gates, portable settlement, source and installed native
30/30 each, actual PostgreSQL/PowerSync plus restore 2/2, and Chromium 2/2 with
no skipped tests. The legacy browser completed three whole-process restarts;
the bounded recovery profile completed two. Official Changesets/Release Checks
passed the clean-source positive and same-input unplanned-export rejection.

The [private qualification artifact 15312507520](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46266366712/artifacts/15312507520)
was downloaded with ZIP SHA-256
`a65b62bfaf8166f9bfe191232985f6dd71332445c0275468cae9d3d4401fd8c5`.
Its installed receipt records the unchanged 4,510-byte SDK archive digest
`b731b9a90c149e2e049c79eeaf32411971aa0e4be7c47b12c99f900efc2c2e4c`.
Restore evidence records actual PG server/dump/restore 18.7 and a 4,425-byte
custom archive with SHA-256
`6049a3c93f24ccbcf4d5f69e7b04630caa2a869a50d2b364d4c085c0c9003924`.

Artifact inspection found that the first SDK SPDX described only its directory,
without the npm component. A separate workflow correction enables the official
installed-package cataloger for this exact archive and asserts actual package
identity against its manifest. The source/build SPDX remains a separate subject.
The earlier successful action alone is not a completed SDK inventory claim.
Read the final [PR #6 delivery record](https://github.com/agent-teams-ai/sync-foundation/pull/6)
for the corrected exact-head artifacts, normal merge and resulting-main result.

## Installed artifact evidence

`tools/check-packed.ts` creates the private contract qualification archive and the
public SDK archive. It checks their installed `dist` bytes, rejects checkout
symlinks/source leakage, and compares every unchanged registry lock record and
non-SDK importer edge. The fixture's two workspace edges become exact file
artifacts; the public SDK archive embeds contract declarations and has no private
workspace runtime dependency or consumer override. Native pnpm may fetch missing
registry metadata while deriving those edges; the complete unchanged graph must
still compare equal. The resulting lock is frozen and its actual isolated
installation is offline. The guide's literal contract-only consumer is strictly
compiled and run in a separate installation without the implementation, engines
or tooling. A second consumer installs only the SDK archive using npm, verifies an offline
locked reinstall, compiles the public root and `./contracts` type entry and
executes the portable example. The guide's SDK manifest and both consumer
examples are extracted verbatim.
The strictly checked `portable-consumer.ts` is copied into that minimal
portable installation. It performs a real file-backed local SQLite command
and atomic receipt transaction, closes and reopens its store, and verifies both
results. It also rejects PowerSync and Get Modular runtime imports when those
optional adapters were not selected. This is service-independent local behavior,
not a claim that the operating system denied every possible network operation.

Successful hosted qualification retains the public SDK archive and the private
contract-only qualification archive with their SHA-256, installed-file hashes
and requested-profile receipt as an Actions artifact.
The artifact is not an npm publication. Consumers must select its exact digest
and remain within the reviewed profile; a moving branch is not an artifact pin.

## Selected LMU artifact and ownership

D18 selects the public registry `live-module-updates@0.4.0`, Resources 0.2.3,
Conformance 0.5.3 and Node 26.12.1, matching the reviewed template cohort.
The `./live` entry exposes finite preparation with a borrowed database and
Host-owned authority; it does not replace the connected PowerSync worker.
The separate GM contract-only archive is an independently compiled and executed
consumer. The source SDK declares that workspace runtime import, embeds its
compiled closure and strips the private coordinate from the public archive.
See [ADR-0004](../decisions/0004-independent-sync-contracts-and-live-composition.md)
and [the D18 qualification plan](../plans/sync-live-composition-alignment.md).
Use the exact current CI evidence before claiming candidate readiness.

### Historical LMU 0.1.0 fixture provenance (through SDK 0.3.0)

The historical fixture installs the unmodified public exports of the private LMU package
packed from [source `25679d10ddc6d24f5ba31aefc93fe61875f72060`](https://github.com/agent-teams-ai/live-module-updates/tree/25679d10ddc6d24f5ba31aefc93fe61875f72060).
The producer retains the unchanged archive and its provenance at accepted
[retention commit `f782339d0954d9b090454f7c1f082eee64d56bbd`](https://github.com/agent-teams-ai/live-module-updates/tree/f782339d0954d9b090454f7c1f082eee64d56bbd/tests/module/fixtures/lmu/25679d10ddc6d24f5ba31aefc93fe61875f72060).
The fixture pins that immutable HTTPS archive and its SHA-512 lock integrity;
its SHA-256 is `334cb34a4ed477b2187441cb379508aa80ececbfe803eba8ae9a1672906b6db0`.
The retained provenance records source identities, build inputs, compiler,
license and all 41 packed-file hashes. No second local copy is a dependency.
The official build used the producer's Node 24.22.3, pnpm 11.25.0 and TypeScript
7.0.2. The Sync fixture additionally tests this exact portable artifact on its
Node 26.11.1 host; this does not rewrite upstream engine metadata or advertise
a broader upstream runtime-support guarantee.

The production `src` tree is unchanged from parent `da34ba61c0998acf526465ba047b4f5eab44d85b`,
whose [native library checks passed](https://github.com/agent-teams-ai/live-module-updates/actions/runs/46075430210).
The child commit changes only documentation. Consumer integration still has its
own strict compilation and actual LMU/GM/SQLite scenario.

The Host owns one canonical generation authority, the durable queue, application
state and one exclusive uploader. LMU owns finite invocation custody and update
reconciliation; Get Modular builds each complete declared composition; Resources
owns actual generation cleanup. A lost publication acknowledgement remains
unknown until the original receipt is reconciled. A generation lease does not
authorize a stale write. Incompatible schema refuses before candidate acquisition.

The ongoing PowerSync network connection, native database, credentials and
durable queue are not replaced by LMU. Browser LMU, process-loss LMU recovery,
streams, hostile extensions, durable plugin installation and incompatible data
migration remain outside this finite single-process join.

## Central bootstrap caller and evidence

`.github/workflows/repository-admission.yml` pins the accepted immutable central
checker delivered through [Central PR #447](https://github.com/agent-teams-ai/.github/pull/447).
Its bounded reader recognizes the selected Foundation/FMS/Stack configuration
and declared native command route without executing consumer code.

Actual hosted bootstrap and native qualification results are recorded separately
in [PR #5 checks](https://github.com/agent-teams-ai/sync-foundation/pull/5/checks),
bound to the candidate source head. The earlier
[PR #1 checks](https://github.com/agent-teams-ai/sync-foundation/pull/1/checks)
remain historical baseline evidence. Read the exact current run before claiming
a successful qualification; installing the caller or committing a test does not
establish its execution result. After normal merge, verify the resulting main
commit and its own complete qualification artifact.

PR #5 completed that delivery on 2026-11-29. The independently reviewed source
`5f600c81f8f34f8ac8b68017e5d0455d52c210ad` merged normally as
`1c26fae5b8bd5872e60faf433131d0a479a1068e`, with the same tree and verified owner
attribution. [Resulting-main run 46254120033](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46254120033)
passed full qualification and repository admission. Its source and installed
native journeys each passed 22 tests, alongside portable settlement, actual
PostgreSQL/PowerSync and production Chromium. Chromium completed seven connected
segments and three whole-process offline restarts, including failed-close retry.

The [retained main artifact 15307336371](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46254120033/artifacts/15307336371)
was independently downloaded and checked. ZIP SHA-256 is
`6c7af8fef69511d4a3e9d6eaf993ab506c53bc41088516d88974d8f2304143f1`;
the contained SDK archive SHA-256 is
`b731b9a90c149e2e049c79eeaf32411971aa0e4be7c47b12c99f900efc2c2e4c`.
Its installed-host receipt identifies that exact main commit. This is a delivered
baseline; later changes require their own qualification and artifact binding.

The checker's `configured_not_qualified` result means configuration recognition.
Central registration, managed Docs admission, required-check enforcement,
production adoption and public release retain their separate owner requirements.
Caller changes must follow reviewed adoption of an accepted immutable revision.

## C2 native Notes input boundary

The [owned Android TEST profile](../../qualification/android-connected/README.md) records the exact RN/PowerSync/native package, decoder, temporary supported typing condition and native-only declaration patch. The existing audited Notes exporter remains the single semantic source; the native materializer verifies the pinned upstream app and frozen SDK identity. Browser caller API and durable semantics remain covered by the real Notes fixture. No public SDK export/dependency manifest, module identity or accepted CMS/ADR byte changes in this correction.

The Android KVM packet/hoisted layout/APK identities and bounded connected receipt are recorded in that profile. Actual native compilation and runtime are separate from Node/Browser checks. The owner limits this delivery to Android and Browser; iOS is excluded without a completed runtime claim. Historical iOS plan/evidence and existing product gates remain unchanged. Publication remains pending registry age and ordinary required release admission. The early split-only `sync-c2-portable-source.patch` evidence is superseded by the complete durable native fixture correction; it was never the full executed native dependency candidate.
