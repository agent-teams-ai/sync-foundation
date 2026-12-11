# D10 — standalone process and package qualification

Owner request (2026-12-11): finish Sync Foundation end to end, use
`node-or-bun` correctly, and keep real product integration out of scope.
This is the successor to the [D9 completion plan](standalone-sdk-completion-plan.md).

## Scope and acceptance

Retain the accepted embedded Library profile, the existing public SDK entries,
one PostgreSQL command/receipt owner, the exact PowerSync/SQLite engines, and
the installed-artifact qualification. No Agent Teams, Orchestrator, Runtime,
Identity, or other product repository is part of this increment.

Use published `node-or-bun@0.3.0` for maintained finite tooling and Docker
commands. Its public executor and explicit Node adapter own launch, concurrent
capture, deadlines and settlement. Sync owns only command arguments, nonzero
exit policy, diagnostic reporting, and its disposable qualification resources.
The package has the required contract already; no upstream API expansion is
needed for these consumers. Do not introduce another generic runner, runtime
autodetection, process supervisor, or SDK runtime dependency.

| Boundary | Implementation and acceptance |
| --- | --- |
| SDK packing and npm/pnpm consumers | Await the shared executor, reject nonzero/signal exits, retain frozen installation and exact archive comparisons. |
| Changesets and Git metadata | Use the same executor with the existing isolated environment and strict textual capture. |
| Committed Git blobs | Export the fixed commit using a disposable separate index, read raw file/symlink bytes, verify every Git blob identity, and preserve the candidate worktree/index. Never decode blob bytes through process stdout. |
| PostgreSQL snapshot/restore | Use native `pg_dump --file`, `docker compose cp`, local byte reads/writes and native `pg_restore` filename input. Keep PGDMP verification, 16 MiB bound, exact archive digests and cleanup of both locations. |
| Projection Docker lifecycle | Await finite controls; keep fixture-owned container/database cleanup and the same immutable service images. |
| Crash witness | Retain the existing `fork` IPC handshake and intentional SIGKILL. The test owns child termination because the shared finite executor has no IPC/readiness/crash contract. |
| No-WAN journey | Retain the existing sudo/unshare network namespace and workflow resource cleanup. Shared direct-child execution does not claim process-tree containment. |

All added process dependencies remain development-only in the tooling and
qualification Host boundaries. The installed Host receives its fixture-owned
Docker policy through the existing source inventory; it does not import root
tooling or gain a reverse dependency. Node-or-bun's 4 MiB per-stream capture
limit fails closed; commands have explicit finite deadlines. The Linux CI job
and fixture cleanup remain the outer owners of service and namespace resources.

## Contract distribution reconciliation

D9 deliberately retains `@agent-teams/sync-contracts` as an independently
installed private qualification archive. The public SDK exposes declarations
generated from that same source at `@agent-teams/sync-foundation/contracts`.
These are distinct delivery boundaries: a public subpath is not an independently
published contract package. This increment does not claim the organization's
internal-module/no-independent-consumer exception, separate public contract
publication, or an independently installed GM descriptor contract.

The accepted neutral contract source and generated declarations remain one
authority. A stronger public distribution/composition boundary needs an owning
successor decision and its artifact/release qualification. In particular,
`PowerSyncConnectorContract` uses the upstream PowerSync interface; copying it
into a homemade neutral equivalent would create a second API. This record
preserves the accepted D9 boundary rather than silently redefining conformance.

## Work estimate and risks

| Work | Estimated changed LOC | Complexity / 10 | Reliability target / 10 | Confidence / 10 |
| --- | ---: | ---: | ---: | ---: |
| Tooling process adoption and exact committed-byte observation | 150–240 | 5 | 9 | 9 |
| Fixture Docker and binary PG bridge | 100–180 | 5 | 9 | 8 |
| Focused real-process/Git regression journeys | 80–150 | 4 | 9 | 9 |
| Pins, source policy, documentation and qualification evidence | 100–180 | 3 | 9 | 9 |

These are estimates, not completed-work counts. Main risks are an unawaited
former synchronous call, a nonzero exit incorrectly accepted as success,
altered binary bytes, cleanup hiding the original failure, and accidental
development dependencies in the public archive.

## Review and execution record

1. Design review: inspect current public node-or-bun contract and all process
   call sites; independently challenge binary handling and contract packaging.
   Completed before implementation: no upstream gap found; raw stdout decoding
   rejected; separate-index export tested with binary files and symlinks.
2. Implementation review: inspect the complete diff, each await and failure
   path, dependency closure, resource cleanup and source-policy changes.
   Independent review checked the full implementation. It identified one
   targeted improvement: also reject node-or-bun in every public SDK manifest
   dependency section, since npm's omitted peers could hide a declaration.
   Implemented alongside installed non-resolution assertions. The hosted
   qualification below passed the actual Docker file bridge.
3. Final evidence review: check exact PR revision, all required CI results,
   installed archives and genuine service/Chromium/no-WAN results. Reconcile
   final documentation and remaining release boundaries. Functional evidence
   passed for implementation revision `840dd4042b4f5c64fc2533171dbe012550ff559a`.
   The remaining gates at that observation and the authoritative current
   delivery record are distinguished below.

Execution order:

1. Pin the existing admitted Node 26.11.1 / pnpm 11.20.0 toolchain and add only
   node-or-bun 0.3.0 to the development dependency graph.
2. Run focused real-process and binary Git regressions, native static gates,
   source tests, installed npm/pnpm consumers and actual Changesets checks.
3. Push one Draft PR and run the existing native service/Chromium and isolated
   no-WAN CI jobs. A queued/running/skipped job is not a passing result.
4. Resolve independent review findings, preserve required checks and qualify
   the final revision before normal delivery. Record resulting-main evidence
   if merge is authorized and permitted by repository governance.
5. Keep npm publication separate from qualification: the existing release gate
   must bind the exact tested archive and source. Do not infer publication or
   real product adoption from a green package qualification.

## Documentation corrections

The quickstart must use the existing SDK-only archive example and valid
anchor; no private-package override is needed. The internal contract archive
must be described as qualification-only. BOOTSTRAP points to the current
MikroORM owner rule without introducing an ORM into portable code or replacing
the existing explicit native qualification drivers. AGENTS and README make the
process-execution owner and its concrete exception discoverable.

## Local verification (2026-12-11)

The pinned Node 26.11.1 / pnpm 11.20.0 environment passed build, native static
gates (FMS/CMS/source dependencies/typecheck/typed lint/full Foundation), both
real process/Git regression journeys, the portable settlement journey, all
32 native source journeys, and all 32 installed Host journeys. Fresh npm/pnpm
consumers compiled and invoked the public archive without private contracts,
Foundation, engine adapters or node-or-bun being installed as portable runtime
requirements. The actual Changesets positive candidate passed; the mutated
candidate was rejected and source state remained unchanged. Release-workflow
positive/negative qualification also passed.

These local results do not claim service/Chromium/no-WAN coverage; the hosted
evidence below records those jobs for its exact revision. The SDK archive is
still byte-identical to the accepted 0.2.0 candidate (SHA-256
`0976f5c29716003fef5610cfa86f9c55f9c792cbdf9e0f5bf31160951c1a946a`);
this increment changes qualification/tooling and documentation, not the SDK API.

## Hosted qualification (2026-12-11)

Functional qualification **PASS** for [PR #22](https://github.com/agent-teams-ai/sync-foundation/pull/22)
implementation revision `840dd4042b4f5c64fc2533171dbe012550ff559a` in
[run 48805295542](https://github.com/agent-teams-ai/sync-foundation/actions/runs/48805295542).
Both required functional jobs completed successfully:

| Evidence | Observed result |
| --- | --- |
| [Native SDK gate](https://github.com/agent-teams-ai/sync-foundation/actions/runs/48805295542/job/150053892453) | Complete `pnpm sdk:check`: 2 process/Git regressions, 1 portable journey, 32 source and 32 installed Host journeys, 9 real service journeys and 2 Chromium journeys; no failed or skipped tests. Native static, Changesets positive/negative and release-workflow qualification also passed. |
| [Direct local no-WAN gate](https://github.com/agent-teams-ai/sync-foundation/actions/runs/48805295542/job/150053892683) | Real installed owner journey in a Linux network namespace with only `lo`, no default route and PostgreSQL over a Unix socket. Lost-ack recovery, read/watch, owner Host reopen and isolation assertions passed. |
| PostgreSQL binary bridge | Actual `pg_dump` and `pg_restore` 18.7 produced and restored the 5,307-byte custom archive with SHA-256 `a914e6adb456bfd38010699af9db736f367a640a675f2e56fc765dbfa665ebd3`. Native restoration and the fresh read-only projection passed; automatic continuity of the old replica remains outside that qualified boundary. |
| Exact SDK artifact | Both jobs recorded the same 9,522-byte SDK archive with SHA-256 `0976f5c29716003fef5610cfa86f9c55f9c792cbdf9e0f5bf31160951c1a946a`; the 5,254-byte private contract archive has SHA-256 `5f6c5d454b34669d3a64ffeea560da86a8b32757426e245a20dc2abc3c42045d`. |

The run retains the source-bound `sync-foundation-840dd4042b4f5c64fc2533171dbe012550ff559a`
and `sync-direct-no-wan-840dd4042b4f5c64fc2533171dbe012550ff559a` artifacts,
plus separate SDK and source SPDX inventories. The native job records
`serviceAndChromium: true`; the isolated job records `directNoWan: true`.
The `publish` job was skipped, so this run makes no npm publication claim.

At this observation of `840dd4042b4f5c64fc2533171dbe012550ff559a`, trusted
identity admission was blocked: [identity run 48805296248](https://github.com/agent-teams-ai/sync-foundation/actions/runs/48805296248)
ended with `startup_failure` before any job executed because GitHub's Actions
event policy blocked `pull_request_target` in this public repository. No identity
PASS had been observed, and merge and resulting-main qualification were pending.
The existing trusted trigger, permissions and immutable central caller were
retained; resolution of the event policy required owner action.

This evidence belongs only to `840dd4042b4f5c64fc2533171dbe012550ff559a`.
It does not qualify a later documentation commit or resulting main. The
[PR #22 delivery record](https://github.com/agent-teams-ai/sync-foundation/pull/22)
is the authority for current delivery status, final-revision checks and
resulting-main evidence.
