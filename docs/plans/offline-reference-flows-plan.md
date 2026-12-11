# D7 — reproducible offline-first reference flows

Status: historical implementation plan on the exact qualified D6 base
`77810a314244717fc94ddc7d2680e5b49f7834f0` (PR #6, qualification 46278529341).
D7 subsequently merged as `c4c7b4aab8ca3f0b0171dd4a66e33f2d48cd2eac`;
its [resulting-main run](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46732101539)
passed. [D11](offline-sdk-boundary-completion-plan.md) owns current corrections;
the original scope and acceptance below retain their historical meaning.
This is a fixture-only increment requested before a real product exists.
Production Identity, public npm publication, actual product adoption and
independent restore continuity remain separate. No production keys, new cloud
service, second queue, generic sync engine or changed public SDK API.

## 1. Baseline and missing coverage

Read [qualification](../integration/qualification.md), the D6 recovery plan
and the existing Notes/Template Hosts before adding scenarios. D6 already
qualifies real offline PWA startup, worker/WASM, one actual schema update,
lost acknowledgements, CAS conflicts, row deletion/revocation, account
separation, bounded D/R/G, native write rejection, close retry, old command
retention, real PG dump/restore and one portable fully local consumer.

The useful gaps for disposable TEST infrastructure are:
- concurrent independently edited copies of the same resource, with distinct
  immutable request identities, competing against one real SQL owner;
- a saturated offline queue with a measured bounded drain and second-device
  convergence after transport interruption;
- actual fresh PowerSync projection rebootstrap from a restored PostgreSQL
  database, while the old unknown command remains held. This is deliberately
  read-only recovery; never automatically reconnect an old queue to new history;
- a reproducible scenario receipt and exact packed/CI evidence. Measure time,
  queue sizes and owner effects, not invented throughput SLOs.

## 2. Implemented work packages and gates

| WP | Fixture journey | Independent oracle |
| --- | --- | --- |
| D7-A | Three native replicas: two edit the same observed revision offline, a third observes; reconnect both with deliberately lost ACK | SQL one committed and one conflict, original request identities, one revision increment, exact conflict text, empty FIFOs, three actual synced projections |
| D7-B | Offline bounded burst, close/reopen, reject ninth command, restore connectivity and drain | Original eight command IDs, no ninth effect, all eight SQL receipts and final revisions, second-device convergence, observed elapsed time (not a production capacity guarantee) |
| D7-C | Actual pg_dump/pg_restore plus separate disposable fresh PowerSync service/storage and clean projection client; old unknown queue custody stays separate | Real PG snapshot digest; new projection reflects restored rows only; no foreign rows; later authorized PG change observed; no upload from clean read-only client; D6 old queue remains held and its bytes unchanged |
| D7-E | Two separately installed Chromium editors submit conflicting offline drafts and explicitly reconcile through the existing UI | Original request IDs, one winner, retained loser input, explicit new resolution, both real projections at revision 3 |
| D7-F | Disposable Chromium origin quota refusal and explicit site-data clear after export | Actual quota error, exact pending bytes after refusal, restored quota allows save, deleted origin has no draft or old send, fresh real projection and explicit manual recovery with a new request |
| D7-D | Test evidence integrated in existing packed service route | Exact source SHA, scenario outcomes/observed metrics, fixture hashes, native/browser/restore inherited gates and both SBOMs. No new CI lane or dependency unless demonstrated necessary |

The existing reference frontend already exercises offline, update, lost ACK,
account expiry/rotation, access denial, current/late response fencing and
query-only SQLite failure. Keep its real browser route required. D7-E adds the missing cross-device UX: competing user edits originate from two
actual independent browsers, then one user explicitly resolves the conflict.
Do not add duplicates solely to inflate the test count.
Fully-local mode uses the existing portable and independent Template
consumer evidence; an artificial cloud login is not a prerequisite there.
D7-F uses the actual Chromium CDP Storage quota override and origin clear
(https://chromedevtools.github.io/devtools-protocol/tot/Storage/), not a mock of
SQLite or a claim of disk failure. A new OPFS allocation is refused; previously
committed input stays readable, quota reset permits save. Site-data deletion is
a deliberate destructive control on an isolated profile; only an explicit
export can preserve erased unsynced text. The test recovers that text by a new
user action after a verified unsent original. It does not qualify automatic
OS eviction, power loss, disk corruption, malicious local storage, or multi-tab
writers. No automatic replay after unknown effects.

## 3. Review passes before implementation

1. Coverage / practical value: reuse existing owners, real engines and packed
   route. Removed proposed duplicate cold-open/update/conflict/account tests.
2. Architecture / DRY: keep all new helpers in test Host boundary; no exports,
   runtime scheduler, protocol abstraction or general backup orchestrator.
3. Failure semantics: use observable barriers, unique rows, explicit read-only
   restored client, no fixed sleep as proof, independent SQL state and queue
   receipts; cleanup must stop clients before owners/databases.
4. Reproducibility / cost: same pinned service image/Node/Playwright/lockfile,
   isolated database/storage and explicit finite deadlines. Record real
   durations and immutable IDs; randomness is only isolation, not scenario
   selection. No automatic retry of failing assertions or skipped tests.
5. Scope / delivery: D6 remains an independently mergeable base. D7 starts
   from its exact source, then must target resulting main without duplicating
   D6 changes. Review the actual candidate independently, fix findings, run
   full exact-head CI, verify artifacts, normal merge and resulting-main CI.

These are author-side plan checks, not a claim of independent approval.
Estimates (handwritten nonblank LOC): 400–650 test/support, 0 SDK runtime,
80–140 docs/config. Complexity 5/10, reliability target 9/10 after hosted
evidence, confidence before execution 7/10. If fresh restore service setup
requires a wider contract or infrastructure change, isolate and document that
failure rather than fake restored replication by seeding local rows.

## 4. Acceptance

All implemented WP scenarios must run through the exact installed SDK on
actual pinned PostgreSQL/PowerSync. Retain distinct explicit scenario evidence,
check the old D6 hold journey, the existing Chromium profile, local consumer
and LMU regression, static gates and private release/SBOM. No skips count as
success. Independently verify exact-head receipts; merge only after review.
Verify resulting main and its artifacts. The result is a reproducible
reference qualification, not a production SLA or deployed product.
