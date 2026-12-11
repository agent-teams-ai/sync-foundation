# D11 — offline SDK boundary completion

Owner request (2026-12-11): challenge whether the whole standalone offline-first
library is complete and fix concrete remaining defects. This follows the merged
[D10 delivery](https://github.com/agent-teams-ai/sync-foundation/pull/22#issuecomment-7625083180)
at `968da43fc0c659e082ea352a8d948a5d96b57c75`; its passing runs remain evidence
for that revision, not proof that every edge has been covered.

## Accepted boundary

Keep portable settlement, optional PowerSync/Get Modular adapters, the existing
feature-owned Notes/Template Hosts, one native retry queue and current supported
Node/Chromium profiles. No real-product integration, generic SyncClient, new
engine, public contract publication or automatic npm release. Foundation remains
development-only. Reuse node-or-bun for maintained finite tooling commands.

## Concrete work and acceptance

| Work | Acceptance | Estimated changed LOC | Complexity / reliability target / confidence (1–10) |
| --- | --- | ---: | --- |
| Public callback semantics | Ordinary options methods retain their original receiver for submit and credential fetch, including an actual native queued command. Review command capture across asynchronous settlement; preserve the same submitted command when persisting its receipt. | 20–60 | 3 / 9 / 9 |
| Failed browser opening | If opening fails after acquiring a native database and cleanup also rejects, retain sealed ownership. Both opening routes refuse another scope; explicit close retries only remaining cleanup and releases the database before reopen. Use the real native closing-listener mechanism in Chromium. | 100–200 | 6 / 9 / 8 |
| Reproducible setup evidence | Measure actual automated isolated-consumer setup/execution with its cache/network conditions. Record source/archive identities. Do not label automation duration as human onboarding time or an SLA. | 20–60 | 3 / 9 / 9 |
| Documentation reconciliation | Match public ownership, 0.1.0 versus the qualified 0.2.0 candidate, runnable gates and historical delivery status to actual code and evidence. | 80–150 | 3 / 9 / 9 |

Estimates are planning ranges, not completed counts. Do not add a second resource
manager or speculative tests; extend the existing Host lifecycle and qualification
journeys. The browser opening regression must first falsify the existing behavior,
then pass with the correction. SDK method-receiver loss was reproduced against
the actual native PowerSync/SQLite queue before implementation.

## Review and execution

1. Audit accepted plans and public promises independently of earlier green CI.
   Inspect the concrete counterexamples and resource ownership before editing.
2. Review fixes, error propagation, callback identity, exact remaining cleanup,
   source policy and documentation. Keep public package compatibility and the
   accepted private contracts boundary.
3. Run focused regressions, static/native gates and the actual installed SDK
   consumers. Qualify real PostgreSQL/PowerSync, Chromium and isolated no-WAN on
   the exact final PR head, then inspect downloaded source-bound artifacts.
4. Use one related Draft PR, the existing identity check and authorized protected
   merge route. Verify final attribution and run the complete resulting-main
   qualification. Record actual delivery evidence in the PR conversation.

No new profile is admitted by these corrections. Independent direct-client
durable custody, automatic post-restore continuity, production operations,
additional platforms/languages and external publication retain their separate
owner decisions from D8/D9.

## Execution checkpoints

- The focused public/native command ran with pinned Node 26.11.1 against the
  old SDK: three existing cases passed and both new regressions failed at the
  intended receiver and receipt/command boundaries. After the three SDK edits
  and rebuild, the same five cases passed. Strict TypeScript also passed.
- Independent source review confirmed unchanged public signatures and
  submit/persist/complete ordering. The native regression is copied into the
  existing independent installed Host route; it does not substitute workspace
  source for the archive. Original receiver identity is asserted explicitly.
- The first Draft PR checkpoint intentionally retains the old browser runtime
  with its new native failed-opening regression. Its Chromium result must
  demonstrate the ownership failure before the lifecycle correction is
  qualified. This checkpoint is not a passing complete delivery.
