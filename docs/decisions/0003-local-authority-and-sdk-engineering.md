---
id: ADR-0003
type: adr
status: accepted
owner: architecture
summary: Keep one PostgreSQL authority, explicit client custody, and the Universal SDK embedded profile; qualify local and remote paths separately.
---

# ADR-0003: Local authority and Universal SDK engineering

Status: accepted architecture direction, 2026-12-01, under the owner's request
to choose the best approach, retain the reasoning, finish Universal SDK and then
migrate Sync. Qualification of each runtime/profile remains separate.

## Why this decision exists

The 2026-11-27 design selected PostgreSQL for relational authority and PowerSync
for offline client projections. On 2026-11-29 the owner challenged the assumption
that a direct Fully Local path would be easy: it could duplicate feature logic,
lose drafts when the local backend is unavailable, and underestimate native
PostgreSQL packaging. Research was recorded in
[D8 issue #8](https://github.com/agent-teams-ai/sync-foundation/issues/8).
The disposable [spike PR #9](https://github.com/agent-teams-ai/sync-foundation/pull/9)
was closed without merging. Its measurements are evidence, not production code.
On 2026-12-01 the owner requested a maintained organization-wide SDK authoring
standard, usable examples, real E2E, and this repository's migration.

The preceding D6 and D7 implementations were independently reviewed and merged
first. D6 resulting main `9f018769b88613abe9b4a030765f12013db07b77` passed
[46729466186](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46729466186).
D7 resulting main `c4c7b4aab8ca3f0b0171dd4a66e33f2d48cd2eac` passed
[46732101539](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46732101539):
portable settlement, 31 source and 31 installed native cases, four service cases,
two Chromium cases, private release qualification and source/artifact SBOMs.
This establishes the predecessor; it does not qualify the changes in D8.

## Decision

1. Keep **one PostgreSQL owner** for the feature's authoritative data, commands,
   receipts, authorization and migrations in local and hosted deployments.
   SQLite is not a substitute authoritative implementation of that same owner.
2. Default Fully Local to direct access to its local owner. The local stack must
   start and perform its promised work without internet, cloud authentication,
   remote discovery or a replication service. WAN independence does not mean
   that a client has durable state when its local owner process is stopped.
3. When the UI must retain drafts or original requests across client/owner
   outages, choose explicit **client custody**. Persist the original request ID
   and payload before first submission, preserve unknown outcomes, and resolve
   or replay the same original request through the owner. A volatile object is
   insufficient. Do not introduce a second automatic retry scheduler alongside
   an already selected engine queue.
4. Use PowerSync with SQLite for remote clients that need offline projection and
   durable authoring. Local PowerSync is an explicit alternative when measured
   feature/query/watch reuse justifies its service, replica and lifecycle costs.
   PostgreSQL as a PowerSync source does not turn the client replica into
   PostgreSQL; see the [upstream topology](https://powersync.com/sync-postgres).
5. Use the required **Universal SDK Library profile** in Engineering Foundation
   for Sync's authoring, strict checks, public contracts, packaging, independent
   installed consumers and release evidence. Foundation stays development-only.
   The neutral contract package must install without its implementation. Reuse
   existing native tools and gates; do not build a new SDK runtime or generator.

There is no implicit switch of Target, parallel authoritative write, local/cloud
fallback, universal entity model or global storage API. Product owners retain
their existing ADRs; this reference does not silently change Orchestrator.

## Alternatives and effort

The following are planning estimates for a bounded feature integration, not
measured implementation sizes or guarantees. They exclude generated code,
existing receipt/authorization logic, native desktop packaging and release UI.
Scores are architecture judgments out of 10, not benchmark results.

| Approach | Estimated new production glue | Estimated qualification code | Ownership clarity | WAN independence | Operational simplicity |
| --- | --- | --- | --- | --- | --- |
| Direct owner, no independent client custody | 100–250 LOC | 150–300 LOC | 9 | 9 | 8 |
| Direct owner with explicitly required client custody | 180–450 LOC | 250–600 LOC | 9 | 9 | 7 |
| PowerSync for both local and remote profiles | 100–300 LOC plus packaging | 250–600 LOC plus platform journeys | 8 | 8 after full local service qualification | 5 |

The selected architecture is the second when independent client continuity is a
requirement; the first is its smaller valid profile when the owner is available
for every promised operation. The third may reduce duplicated feature behavior
and remains a serious option. We do not reject it on a small latency benchmark.

For a product with an already authorized owner API, the earlier planning range
was 100–250 LOC/config for shared PowerSync composition and 80–250 LOC per
feature for projection/decoder/receipt mapping. Packaging a local PowerSync
service and lifecycle across native platforms was separately estimated at
300–900+ LOC plus platform E2E. These cannot be added as if they were independent
measured tasks. The work includes installation, credentials, schema evolution,
access revocation, unknown results and shutdown; a PostgreSQL backend alone does
not make complete PowerSync integration a 20-line task.

The maintained direct reference revised the optimistic first range. Against the
D7 baseline, its private read/watch contracts, adapters, access bridge and SQL
invalidation add **406 lines and remove 1** across seven files. Its three real
journey files add **562 lines**, and the isolated Linux job initially adds
**53 lines** before artifact-retention integration. These counts include comments
and blank lines, exclude the shared packed runner, and are not public SDK runtime
growth. The direct profile still does not provide independent durable drafts or
original-request custody, so 405 net lines is not an estimate for a complete
offline authoring client. Use this actual observation when reassessing feature
duplication instead of retaining the 100–250 range as an implementation promise.

## What the spike actually showed

Exact research source `a1b3bac46a820621ee0f10eae61bc25d3d1cee70` passed
[46314053222](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46314053222).
Downloaded artifact `15331745502` had verified ZIP CRC and SHA-256
`211e68041f57ca1aec0a9e5ae5733ddb06a3c0b4b419a7257f0698acd116b5f5`.
The source-bound `local-topology-spike.json` compared the same PostgreSQL owner
with actual PowerSync stopped and then running, not two different backends.

| Warm loopback observation | Direct | PowerSync projection |
| --- | --- | --- |
| Submit until observed authoritative revision, median / p95 | 3.7 / 5.3 ms | 992.3 / 1155.3 ms |
| PostgreSQL container memory snapshot | 73.51 MiB | 95.76 MiB |
| PowerSync container memory snapshot | stopped | 351.3 MiB |

Ten warm samples and container snapshots do not establish startup, steady idle,
load, disk, battery or user-perceived latency on supported desktops. The spike
did not prove OS-enforced WAN denial, common read/watch semantics, client crash
custody, PostgreSQL process restart recovery or native packaging. Its archived
SQLite experiments must not be described as a PostgreSQL topology proof.

## Ten perspectives that changed or constrained the conclusion

| Perspective | Risk discovered | Required consequence |
| --- | --- | --- |
| Domain ownership | Direct and replicated paths can apply different conflict or authorization rules | One command/receipt owner; test the same original request and revision semantics |
| Failure domains | No internet and no local owner are different outages | State the exact availability guarantee; add client custody only when required |
| Feature behavior | Direct reads can duplicate query, watch, mapping and optimistic state | Qualify a narrow common feature read/watch seam; reassess total feature glue |
| Uncertain outcomes | Lost acknowledgement can lead to duplicate edits | Persist original identity before send when custody is promised; resolve/replay it |
| UX | Cached, authoritative, unavailable and unsent states can look identical | Surface source/freshness and retain explicit unknown outcomes |
| Resources | Replication adds service, bucket storage, WAL and startup cost | Measure the chosen installation; warm CI snapshots are insufficient |
| Native distribution | PostgreSQL needs binaries, migrations, upgrade/rollback and cleanup | Treat OS/architecture packaging as its own qualification before product claims |
| Database lifecycle | Restoration can invalidate cached progress and receipt assumptions | Retain the accepted incarnation/scope/retention recovery protocol and fresh projection |
| Access | A disconnected replica may outlive a revoked lease | Recheck owner access, scope and expiry; do not treat cached state as authorization |
| Maintenance and DX | A second framework could hide existing engines and create more APIs | Shared development workflow, explicit small ports, actual installed examples and existing tools |

The strongest counterargument is feature duplication. Direct transport is a
small part of the cost; rebuilding equivalent observation, optimistic state and
draft recovery can exceed the replication service cost. Reopen the local profile
choice if actual applications demonstrate that result. Do not make a mandatory
PowerSync service the default before measuring it, and do not claim direct mode
is universally simpler because a SELECT is faster.

## Observation and resource semantics

The direct reference is a current-state observer, not a durable ordered event
feed. PostgreSQL NOTIFY is a wake-up hint; establish LISTEN before the first
authorized snapshot, reread after notifications, and fence late callbacks. This
reference reports listener failure as unavailable and requires the Host to close
and reopen it for a fresh snapshot; it has no automatic reconnect manager.
Consumers that require durable replay need the owner's existing
event/receipt contract, not an invented guarantee on NOTIFY.

The common private `NotesReader` surface reports owner snapshots as
`snapshot-at-read` and cached projections as `replication-unconfirmed`. A missing
cached projection is unobserved; an empty owner snapshot is scope-filtered absence.
The direct adapter borrows the Host's pool for its fixed owner database and actor;
it is not a browser PostgreSQL client or a multi-Target pool router. Commands and
receipt confirmation still use the same existing owner and public `settleUpload`.

Keep cleanup debt after failed unsubscribe and allow an explicit close retry.
Seal admission synchronously, share concurrent closure, do not repeat successful
disposers and do not close a borrowed store. The reviewed Notes fix addresses
that observed bug. It does not invent a generic SyncHost or lifecycle manager.
Notes may track an owner-outcome request, so its current close can wait on that
transport; it does not promise bounded physical cancellation or queue drainage.

## Evidence and reopening

The [D8 plan](../plans/offline-sdk-dx-plan.md) and
[SDK adoption record](../integration/universal-sdk.md) own the concrete changes
and native commands. Add exact source/run/artifact evidence as it completes.
Independent review, hosted qualification and resulting-main execution are
separate facts. Keep public npm publication, production product rollout and
desktop/mobile packaging outside this private reference claim.

Reconsider this decision when actual feature duplication, target-platform
limitations, independent authoring requirements or measured operational costs
change its premises. Record a successor ADR rather than rewriting this history.
