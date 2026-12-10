# D8: Universal SDK adoption and local reference

Owner-authorized continuation of [issue #8](https://github.com/agent-teams-ai/sync-foundation/issues/8),
2026-12-01; updated 2026-12-09 for the published baseline and source successor. Architecture and reasoning are in
[ADR-0003](../decisions/0003-local-authority-and-sdk-engineering.md).
The D6/D7 predecessor is verified main
`c4c7b4aab8ca3f0b0171dd4a66e33f2d48cd2eac`, qualification
[46732101539](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46732101539).

## Delivery order

Historical D8 delivery is merged in #10; #19 followed with dependency fixes.
The [D9 plan](standalone-sdk-completion-plan.md) owns the standalone successor.
The central #503/#507 proposals described below are historical closed PRs;
current E-profile adoption uses the already admitted graph, not those proposals.

1. The maintained Universal SDK authoring path in
   [Foundation #511](https://github.com/agent-teams-ai/engineering-foundation/pull/511)
   is merged. Its ordinary library, TypeScript/Go service calls, Rust/Python
   binding, literal documentation examples, independent installed artifacts and
   refusal controls are available through the existing Foundation development API.
2. The historical central [standard proposal #503](https://github.com/agent-teams-ai/.github/pull/503)
   and [graph proposal #507](https://github.com/agent-teams-ai/.github/pull/507) are
   closed without merge; they are not prerequisites for this standalone SDK. The
   maintained organization standard now documents the E — embedded profile, and
   [Foundation #511](https://github.com/agent-teams-ai/engineering-foundation/pull/511)
   is merged. Keep Sync on its admitted Foundation 4.0.3 / FMS 0.4.4 / Stack 0.4.0
   tuple. The optional 4.2.1 / 0.4.7 graph upgrade is not required for D9 and is
   deliberately not adopted.
3. Sync main records the E — embedded library profile through #16. D8 preserved
   the published 0.1.0 registry artifact; D9 prepares an independently qualified
   0.2.0 candidate while keeping 0.1.0 immutable and retaining existing governance.
4. Qualify the narrow direct owner reference and review all changes independently.
   Bind completion to exact source, installed archives and resulting-main execution.

## Concrete work

| Gap | Change | Meaningful verification |
| --- | --- | --- |
| Contracts require installing implementation | Keep a private, engine-neutral contract source package; embed its declarations in the public SDK archive and expose type-only `./contracts` | Literal private contract consumer installs only the contract archive; a second clean consumer installs only the SDK archive and strictly compiles the public type-only subpath |
| SDK authoring route is scattered | `sdk:check`, `sdk:pack`, agent instructions and one adoption guide | Same native CI entry; both exact packed archives; no source aliases |
| Failed cleanup cannot be retried | Keep failed observation disposers owned and retry remaining debt | Fail once, concurrent close, explicit retry, no late publication, borrowed SQLite still usable |
| Close documentation overpromises local-only waiting | Describe tracked owner requests truthfully | Existing local writes and recovery cases retained; no bounded-cancel claim |
| Direct local path lacks feature observation proof | Narrow owner-scoped current-state reader/watch reference | Same PostgreSQL command/receipt owner, authorized snapshots, notification/reread and late-callback fence |
| Loopback is mistaken for no-WAN proof | Isolated Linux native qualification with no network route and Unix PG socket | Actual cold consumer and command/read behavior; failure is not a skipped pass |

Use existing PowerSync queues and Get Modular resource ownership. A small finite
work drain does not justify a new public lifecycle framework. Notes and Template
remain independent reference Hosts consuming the same implementation archive.
Direct reference types must not promise unimplemented draft or conflict methods.

## Required retained behavior

Preserve `submit -> persistReceipt -> complete`. A rejection or lost response
must not acknowledge the transaction. Keep original request identity, receipt
retention, incarnation binding, access checks and conflict behavior with their
existing owner. Existing source, installed native, real service, Chromium OPFS,
multi-replica, restore and Changesets release-qualification cases remain required.

Qualifying the two source archives must preserve the whole unrelated registry
graph and record both archive hashes. The public SDK archive embeds declarations
and has no runtime dependency on the private contracts workspace. Separate source
SBOM from the actual published SDK package SBOM.
Released API baseline adoption remains the existing owner capability. The SDK's
published 0.1.0 baseline is retained; the separate contracts source package and
test fixture remain private 0.0.0 packages and are not represented as npm releases.

## Honest completion boundaries

The current source successor delivers maintainable SDK engineering, installed
archive qualification and reference behavior; it does not replace the already
published 0.1.0 registry artifact. The D9 0.2.0 candidate and its separate registry publication remain
tracked by [#2](https://github.com/agent-teams-ai/sync-foundation/issues/2) and
requires its own exact version, archive and explicit manual publish dispatch.
Native desktop
installation/upgrade/rollback, production IAM and product rollout require their
own owner qualification. A Linux network-isolation test is not a Windows/macOS
installer test. Go/Python tooling references in Foundation do not make this
TypeScript implementation available in those languages.

If an independent direct client-custody profile is not implemented, say so.
Existing PowerSync/SQLite durable authoring remains the qualified option for
that requirement. Do not replace it with an in-memory draft and call it offline
durability. Before adding a direct custody profile, require original ID/payload
commit before first send, process loss/reopen and unknown-outcome resolution.

Measure changed production glue, tests/config and moved code separately. Do not
report a percentage of universal readiness without an explicit capability
denominator. The artifact/run evidence, supported-target matrix and remaining
boundaries are the completion record.

## Historical external central admission investigation (not a current blocker)

The dated read-only investigation of central PR #507 run
[46731617174](https://github.com/agent-teams-ai/.github/actions/runs/46731617174/job/142944242488)
found a `Required main scope drift` refusal against the protection profile at
that time. This records why the proposed central graph upgrade was not merged;
it does not describe the current Sync repository state or block the E-profile
SDK.

The current maintained organization standard recognizes the E — embedded
profile; Foundation #511 is merged; central #503/#507 are closed without merge.
Sync continues to use its already admitted development graph. No branch
protection, bypass, frozen source or other owner's work was changed to obtain
the local qualification. Reopen central governance only if the organization
standard owner explicitly requires a new shared capability; it is not a D9
acceptance item.

This historical governance investigation is separate from successful SDK
source, packed-consumer and behavioral qualification. The current standalone
work and exact release boundary are tracked in the
[D9 plan](standalone-sdk-completion-plan.md).
