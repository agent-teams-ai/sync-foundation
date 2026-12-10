# D9 — standalone Sync Foundation completion (no product adoption)

Owner scope, 2026-12-10: finish the SDK and its independent reference Hosts end to end. Do not integrate, deploy, or change Agent Teams, Orchestrator, Runtime, Platform, Identity or another real product. This is a bounded successor to [D8](offline-sdk-dx-plan.md), not a new Sync framework. [ADR-0003](../decisions/0003-local-authority-and-sdk-engineering.md) remains authoritative.

## Verified baseline

- Main `0bc4b80d557c6895d0ef759db6fde4c8c8a4d75e`: [#10](https://github.com/agent-teams-ai/sync-foundation/pull/10) and [#19](https://github.com/agent-teams-ai/sync-foundation/pull/19) merged; [main qualification 48189331794](https://github.com/agent-teams-ai/sync-foundation/actions/runs/48189331794) and admission passed. Published npm 0.1.0 is the earlier artifact, not the D8 archive.
- Current reference qualifies Notes and independent Template Hosts, portable settlement, PowerSync/SQLite, real PostgreSQL, installed Chromium PWA, retention/restore, native crash recovery, finite GM/LMU replacement, and Linux direct no-WAN.
- D8 already documents optional independent direct-client custody as a separate profile. Use the existing PowerSync/SQLite profile where it is needed. The direct profile promises current owner read/watch and same-ID owner receipt recovery, not durable offline drafts across independent client loss. Do not add a second queue or speculative public facade.
- Foundation #511 is merged; central #503/#507 are closed without merge. The current maintained standard recognizes the E profile and Sync's accepted development graph works. Do not reopen historical central PRs or upgrade shared pins without an actual need.

## Execution ledger

| ID | Work / exact owner | Acceptance | Estimated changed LOC | Complexity / reliability target / confidence (1–10) |
| --- | --- | --- | ---: | --- |
| D9-1 | Reconcile this plan and canonical docs; retain historical evidence | Every supported claim has a test or explicit limit; no stale central blockers | 100–180 docs | 3 / 9 / 9 |
| D9-2 | Extend existing private direct reference and fixtures only | Same PostgreSQL database across explicit owner Host close/reopen; original request/receipt and revision survive lost ACK and replay; previous session remains invalid; actual LISTEN connection loss reports unavailable, explicit close/reopen obtains current owner snapshot; lease expires naturally without a new mutation; no late callbacks; run in service and isolated no-WAN paths | 110–220 test, 0–60 runtime only if proven needed | 6 / 9 / 8 |
| D9-3 | Qualify external npm consumer of the packed SDK and prepare version 0.2.0 | Actual clean npm install from exact SDK tarball and frozen offline reinstall, strict public root/contracts compile, no private runtime dependency, ordinary portable execution; retain existing pnpm and independent Host cases | 45–100 test/config, 25–65 docs | 5 / 9 / 8 |
| D9-4 | Close publication gate mismatch | Manual publication remains opt-in; both native and direct no-WAN jobs must succeed first; admission and all applicable CodeQL jobs are exact-SHA bound; explicit version input must match qualified manifest; preserve trusted publisher, integrity/provenance, negative controls | 30–80 workflow/test | 5 / 9 / 9 |
| D9-5 | Finish source delivery and release handoff | One Draft PR, exact-head real full gate, artifact inspection, review and ordinary authorized merge, then resulting-main full qualification; record actual checks and remaining release dispatch | 30–80 docs | 4 / 9 / 8 |

Estimates are planning ranges, not size targets. No new production dependencies or public runtime service, new feature module, generator, adapter family or product-specific code. Keep Foundation development-only and preserve the installed API/peer boundary. Reference Hosts own durable state and the one existing queue. Do not add automatic reconnect or new release automation.

## Concrete verification order

1. Read actual source and compare to the D8 qualification. Check active branches/PRs before writing. Use pinned Node 26.11.1 and pnpm 11.20.0; if local execution is unavailable, use the existing hosted exact-head gate rather than falsely reporting local execution.
2. Add the direct lifecycle journey to the existing private test-support route. Use only disposable fixture connections, explicit owner restart and fresh session, and the existing owner transaction/receipt path. A failed LISTEN is not an available projection; reopen is caller-driven. Verify no stale callbacks after close. Do not imply an operating-system or database-server crash from an in-process Host restart.
3. Reuse `tools/check-packed.ts`: the isolated npm consumer installs only the implementation archive, compiles public root and contracts and performs the portable owner/receipt operation. Verify package version, absence of the private package, lock stability and SDK file hashes. The existing pnpm consumers, service/Chromium/LMU cases, restore/retention and no-WAN import guards remain required.
4. Prepare 0.2.0 manifest and changelog; keep all prior public exports compatible, contracts private internally, no separate contracts publication. Keep 0.1.0's registry history immutable. In the existing workflow require native and direct jobs to succeed and exact requested release version; test failed/missing gates and preserve original publisher refusal checks. No publication on push, PR or default manual invocation.
5. Inspect all changed files in review, including failure handling and exact scope. Run current-head admission, native, no-WAN, CodeQL and release checks; record exact source/receipt/archive identities; do not count skipped publisher as publication success. Preserve protections; use only the authorized merge route and record actual approval/self-review distinction. Re-run/observe resulting-main through existing workflow.
6. A public 0.2.0 release is a distinct external write: use existing explicit approved `workflow_dispatch` on qualified main with `publish: true` and exact version, then verify registry integrity, signed provenance and independent install. Never substitute a mock registry write for publication. If dispatch is unavailable or release authorization is not explicit, retain the fully qualified release candidate and the exact owner handoff.

## Review passes and limits

- Ownership/DRY: use existing Notes/Template, not a generic Host framework; no second authority, retry queue or fallback.
- Lifecycle: distinguish lease expiry, broken listener, owner HTTP Host restart, client process loss and PG server restart. Only claim executed scenarios.
- Release/API: additive type-only subpath, retain 0.1.0 historical npm archive, no unpublished dependency in 0.2.0.
- Compatibility: same native gates, lock graph and peer versions; no changes to external repositories or product data.
- E2E: use real PG/PowerSync/SQLite/Chromium and actual SDK archives; explicit negative controls, exact-head and resulting-main evidence.
- Scope: native desktop/mobile installers, actual production IAM, production operations, product rollout, independent direct custody, unsupported languages and speculative adapters are not required for this standalone release. Keep their limitations in the existing adoption guide. The open D8 issue can retain wider follow-ups; do not close it as if real product adoption had happened.

Review passes above are author-side plan critique, not independent approval or test results. Completion means the bounded SDK candidate and reference journeys are actually qualified and delivered, with actual public registry status reported separately.
