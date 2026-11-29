# Relational SDK and offline client qualification

The first private relational profile was delivered in
[PR #1](https://github.com/agent-teams-ai/sync-foundation/pull/1).
[PR #5](https://github.com/agent-teams-ai/sync-foundation/pull/5) extends it with
feature-owned headless clients, durable authoring and a production-built offline
web reference. Its [plan](../plans/offline-client-contracts-plan.md) and
[quickstart](offline-client-quickstart.md) define the bounded candidate.
Current-source execution and independent review remain required; the earlier
profile's successful runs do not qualify the new implementation.

This profile qualifies an embedded library and disposable Hosts. Product adoption,
production operations and [public npm release](https://github.com/agent-teams-ai/sync-foundation/issues/2)
are separate milestones. Read current exact-head CI results before claiming a
successful qualification; a committed test is not its execution result.

## Runnable routes

Use the exact Node and pnpm versions in `.node-version` and `package.json`.
Install the frozen lock, then run `pnpm build`. The Stack-owned strict compiler
checks fixtures and tools as well as the library; no runtime compiler or
Foundation dependency enters the portable package.

| Command | Boundary exercised |
| --- | --- |
| `pnpm check:static` | Tool metadata, dev-only/registry checks, FMS/CMS, source coverage, strict TypeScript, typed lint and full Foundation checks |
| `pnpm test` | Portable settlement ordering, real SQLite queue/reopen, SIGKILL recovery, Notes durable draft/admission/access journeys, independent SQLite Template authoring and finite LMU join |
| `pnpm test:packed` | One SDK archive, isolated installation, unchanged registry graph, strict installed fixture compilation and the same native journeys |
| `pnpm test:packed:services` | The same installed SDK with actual PostgreSQL/PowerSync and Chromium |
| `pnpm check` | Complete static/native route plus installed PostgreSQL/PowerSync and Chromium journeys |
| `pnpm test:replication` / `pnpm test:browser` | Direct fixture diagnostic routes; the full gate runs these against the installed archive |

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
Template admits one mutable draft and eight retained creations. The reference
profile does not qualify physical quota exhaustion, eviction recovery,
long-offline retention, server restore or a production identity provider.
Unknown remote revocation cannot immediately revoke a disconnected copy.
Protected recovery uses the Host's current known access decision.

`tools/check-packed.ts` creates one SDK archive, checks its installed `dist`
bytes, rejects checkout symlinks/source leakage, and compares every unchanged
registry lock record and non-SDK importer edge. Only the SDK workspace edge
becomes the exact file artifact. Native pnpm may fetch missing registry metadata
while deriving that edge; the complete unchanged graph must still compare equal.
The resulting lock is frozen and its actual isolated installation is offline.
The strictly checked `portable-consumer.ts` is copied alone into the minimal
portable installation. It performs a real file-backed local SQLite command
and atomic receipt transaction, closes and reopens its store, and verifies both
results. It also rejects PowerSync and Get Modular runtime imports when those
optional adapters were not selected. This is service-independent local behavior,
not a claim that the operating system denied every possible network operation.

Successful hosted qualification retains the private archive and its SHA-256,
installed-file hashes and requested-profile receipt as an Actions artifact.
The artifact is not an npm publication. Consumers must select its exact digest
and remain within the reviewed profile; a moving branch is not an artifact pin.

## Selected LMU artifact and ownership

The fixture installs the unmodified public exports of the private LMU package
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
