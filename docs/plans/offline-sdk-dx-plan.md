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
2. Prepare the required [organization standard](https://github.com/agent-teams-ai/.github/pull/503)
   and [exact graph adapter](https://github.com/agent-teams-ai/.github/pull/507).
   The initial exact trees were independently reviewed and passed normal CI. Their ordinary
   central merge is blocked by the existing required admission source's mismatch
   with the current protection profile; the SDK task does not alter that protection.
   Current source revisions, checks and live delivery readbacks are retained in issue #8.
   Keep Sync on its already admitted Foundation 4.0.3 / FMS 0.4.4 / Stack 0.4.0
   tuple and immutable caller. These provide the authored Library mechanisms.
   The optional 4.2.1 / 0.4.7 upgrade waits for actual central admission.
3. Sync main records the E — embedded library profile through #16. This successor
   preserves that profile, adds the documented `sdk:check`/`sdk:pack` route, and
   retains the public 0.1.0 package baseline and existing source governance.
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

## External central admission blocker

Read-only investigation of central PR #507 run
[46731617174](https://github.com/agent-teams-ai/.github/actions/runs/46731617174/job/142944242488)
found that immutable v4 passed source preflight, frozen installation, strict
compile, focused checks and full native central checks, then refused the live
protection profile at final binding (`Required main scope drift`). That dated readback
contained an additional explicit main selector, an update restriction and an
owner actor in always mode; the immutable source admits the predecessor profile.
Later live settings can change independently of this historical failure. Issue #8
records the current readback, required GitHub approvals and exact delivery state;
do not infer current settings from this archived run.
Changing only the first comparison or rerunning it cannot qualify the current
profile. The existing V14 transition is finite authority for its own PR/canaries,
not permission to admit these SDK PRs. No protection, bypass, frozen source or
other owner's work was changed. The governance owner must qualify an ordinary
admission source for the intended current profile before #503/#507 can merge.
This is separately recorded from successful SDK code and behavioral qualification.
