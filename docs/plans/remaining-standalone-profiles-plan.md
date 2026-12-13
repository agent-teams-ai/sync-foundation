# D13+ — complete the remaining standalone profiles

Owner request 2026-12-11: complete the remaining library work named after D12,
without changing real product repositories. Baseline: `bcf920df7e3f248789f267f1bc631800f28215b5`
([D12 delivery](https://github.com/agent-teams-ai/sync-foundation/pull/24#issuecomment-7630351071)).
Use the existing SDK, PowerSync, Get Modular, LMU, Foundation, Stack and
node-or-bun boundaries. No new sync engine, database abstraction, global
business model or competing retry owner.

## Delivery order and falsifiable gates

| Increment | Observable result | Estimated changed LOC | Complexity / reliability target / confidence |
| --- | --- | ---: | --- |
| R0 — 0.2.0 | Existing exact-main manual trusted-publish route; registry integrity, signed provenance and clean install. No overwrite or disabling guards. | 0–50 docs | 3 / 9 / 8 |
| D13 — mixed-feature upload | One native queue and one connector dispatches immutable single-insert transactions to distinct typed Notes/Template owners. Same-ID retry after one owner's lost result leaves the next feature pending; real PG, SQLite, installed SDK and GM composition. Reject duplicate/unknown route and unsupported shape before submission. | 120–260 runtime/fixture + 120–220 tests/docs | 6 / 9 / 8 |
| D14 — shared browser writer lifetime | Qualify the supported upstream browser multi-tab mode with two actual pages, stable scope, concurrent draft admission, close/crash/reopen, one effect/receipt and no second uploader. Determine whether upstream locking is sufficient before adding a mechanism. | 200–600 | 8 / 9 / 5 |
| D15 — saved schema and restored authority | Explicit versioned feature migration with real pending old-format data and restart/rollback; qualify ordinary app recovery using its existing bounded-retention and restored-owner contracts. Never infer continuity or automatically replay unknown effects after restore. | 250–700 | 8 / 9 / 6 |
| D16 — direct client custody | Opt-in durable draft and original-ID/payload custody during Host loss; use one existing owner idempotency/receipt contract, with actual process loss/reopen and reconciliation. No PowerSync/replica dependency in the direct profile; no second queue over PowerSync. | 300–800 | 8 / 9 / 6 |
| D17 — runtime and Identity profiles | Explicit supported desktop/mobile platform adapters and disposable Identity-backed integration with actual current access/revoke/expiry; run on each advertised target. Production app packaging/operations and product policy stay with their owners. | 500–1,500+ | 9 / 9 / 4 |

Estimates are initial sizing, not actual work or an unconditional support claim.
Arbitrary user-authored schema migrations cannot be promised by a generic
library: demonstrate versioned compatible and incompatible migrations with
retained work. Likewise a restored database with unprovable original outcome
must hold, not automatically resend. The owner of each product still chooses
business authorization, retention, operational backup and native packaging.

## D13 boundary and plan critique

- Architecture/DRY: one generic routing mechanism at the existing PowerSync
  adapter, not a registry service, queue or per-feature independent uploader.
  Route creation binds typed decoder, submit and durable receipt functions;
  retain existing portable settlement ordering and refusal identities.
- Correctness: composition rejects empty/duplicate route sets before reading
  the queue. Snapshot table bindings at construction. The router reads only the
  FIFO head, does not scan past a refusal, and permits exactly one PUT per
  transaction. Failures must retain original bytes and later feature work.
- Compatibility/DX: preserve existing single-table public APIs and methods'
  receivers. Reuse the same optional GM connector capability; scope credentials
  and lifecycle remain with Host. Add a compact example using public imports.
  Do not advertise multi-feature UI/admission or multi-tab writers merely from
  uploader qualification.
- Lifetime: static routing belongs to one fixed Host generation. Preserve the
  existing D11/D12 live-update/LMU regression; new mixed-profile live replacement
  is not claimed until its own in-flight test. Queue and database do not belong
  to a replaceable module generation.
- Evidence: existing complete `pnpm sdk:check` plus the installed native/service
  journeys. Verify source-bound archives, review final head, and merge only
  under the existing governance. Do not publish a new API under a version whose
  bytes were already published. Preserve R0's exact candidate until release is
  reconciled.

Do not treat this plan as implementation or approval. Record actual changed
LOC, limitations, exact checks, and delivery references in the owning PR.

## Review checkpoint before full qualification

The first implementation is on Draft PR #25; the previous D12 archive remains
on main. Keep the new public routing API under a distinct 0.3.0 source candidate
rather than changing 0.2.0 after qualification. Do not publish until R0 has
been reconciled. The routed binding hides its native completion capability
behind a factory-owned symbol; consumers supply only the typed owner options.
The SDK remains an embedded library, with no new package or dependency.

D14 source/research: the existing browser Host explicitly selects
`SimpleOpfsVFS` and `enableMultiTabs: false`; the Notes admission guard is a
per-database WeakSet, and scope close/refresh disconnects uploads. The upstream
[Web SDK options](https://powersync-ja.github.io/powersync-js/web-sdk/globals)
document a shared sync worker in multi-tab mode, with the actual uploader
callback moving between tabs. Enabling that option alone cannot qualify the
Host's queue-capacity, lease invalidation, in-flight handoff or close behavior.
First prove the pinned engine's shared DB/worker semantics and scope binding;
serialize admission using the actual shared storage/Host mechanism only where
necessary. Do not introduce a second sync-worker owner. D14 is not delivered.

D16 source review: the existing direct no-WAN profile explicitly excludes
SQLite and PowerSync imports. Its owner receipt/restart journeys demonstrate
owner-side custody, not client-side custody. Preserve that profile unchanged.
The optional direct-custody profile may use a separate narrowly scoped client
SQLite store, retaining the original ID, payload, actor/Target and owner window
before the first attempt. Reuse the existing owner lookup, bounded recovery
contract and portable settlement; an absent receipt after unconfirmed restore
must not be sent automatically. D16 is not delivered.

## D16 bounded direct-client implementation checkpoint

The optional Node/SQLite fixture binds one note, actor, Target and initially
verified owner window to a file created exclusively by its Host. It permits
one pending original at a time, preserves newer draft bytes independently, and
retains completed receipts. It never silently creates a new scope for a missing
existing file, renews the original's window, imports a PowerSync runtime, or
starts a background retry scheduler. The Host must serialize custody lifetime;
concurrent writers and multi-process sharing are not admitted. The feature
supplies the reviewed draft base; the store does not implement implicit rebase.
The shared Notes dispatch use case now owns the existing resolve/submit/confirm
protocol in both cached and direct profiles. Public portable settlement still
persists the receipt before completion. The default direct-no-WAN reader is
unchanged and remains free of SQLite and PowerSync.

Qualification must show the actual separate SQLite child commit followed by
SIGKILL (specialized IPC witness, same exception as offline.test.ts), offline
transport failure, lost owner response after PostgreSQL commit, same immutable
original and one receipt without a second send, newer draft retention, scope
mismatch refusal, and a sticky continuity hold after owner restart and reopen.
A positive matching receipt may still complete after a hold; absence cannot
restore admission. Actual PG backup restore remains the existing D15 bounded
recovery journey; no inference of restore continuity from this restart test.
This checkpoint is implementation pending exact-head CI, not delivery.

## D14 shared-browser checkpoint

The optional v2 `multi-tab` build uses its own named OPFS store and upstream
PowerSync shared workers. Its fixed origin/Target/actor is shared by tabs,
with a Web Locks admission fence around the existing Notes admission use case
and diagnostic enqueue. Draft revision CAS remains in SQLite. Only the
engine owns upload/retry; there is no new leader-election or retry worker.
Explicit disconnect/refresh pauses the shared stream; closing a tab releases
only its provider after its tracked work. The existing cooperative lease is
checked on reads/writes and cross-tab denial invalidates other open scopes.
No bearer is placed in shared storage. This is a fixed-version, same-origin,
cooperative lease reference, not general production IAM or simultaneous
mixed schema-version tabs. No automatic import from the single-tab store.
The standard D12 build and bounded retention profile are unchanged.
Qualification requires two actual pages in one persistent Chromium profile,
concurrent draft CAS/admission, native lost-ACK recovery, provider departure,
cold offline reopen and access refusal across the shared scope. This checkpoint
does not claim successful qualification until the installed E2E has run.

## Mixed admission and saved-schema rollback

The original D13 routed settlement case did not exercise the feature-level
Notes queue inspection when a Template entry is the FIFO head. The fixed
Host explicitly names its other command tables to Notes. Notes does not
decode foreign feature data or complete its transactions; each route owns
that validation. The installed service case now admits both features using
their actual saved-draft APIs, after real initial projection, with Template
first. Independent feature admission limits remain distinct; this is not a
generic cross-feature business quota or mixed-feature browser UI.

D15 adds an installed service journey against the actual native SQLite
schema and PostgreSQL owner: v1 admission, v2 newer draft and annotation,
v1 reopen/rollback, explicit refusal to mutate the unsupported draft,
incomplete export, settlement of the unchanged compatible original, and
v2 reopen with the complete newer draft and observed owner receipt. It is
a concrete compatible evolution/older-reader refusal, not a guarantee for
arbitrary application data transformations. Existing actual PG backup restore
and bounded recovery remain mandatory; the ordinary D12 stable-owner app
does not infer continuity from backup contents alone.

## Installed qualification checkpoint at 1d77c9b

[Exact CI](https://github.com/agent-teams-ai/sync-foundation/actions/runs/48856584730)
completed successfully for installed mixed feature-owned admission, real
v1/v2/v1/v2 native saved-schema rollback, and the shared Chromium writer
lifetime. The separate no-WAN lane also passed. This does not establish npm
publication, production IAM, or arbitrary migration support. The next
increment exposes the shared mode in the normal standalone CLI/UI and adds
cross-platform portable SDK installation evidence without rebuilding the
published candidate on other platforms.

## Ordinary restored-owner route (D15 successor)

The prior actual pg_dump/pg_restore fixture qualified bounded original identity
and held recovery; the ordinary example previously assumed stable owner data.
The optional recovery-only launch now selects a separately restored database
with the same existing Target, refuses missing binding and seed identities,
sets a persistent owner hold, and never activates the owner or returns a
credential for the original PowerSync service. Its normal service command
starts only PostgreSQL and stops the old scoped PowerSync service.
The maintained browser uses the existing single-tab OPFS store and existing
recovery composition, with explicit held-only binding for matching positive
receipts from legacy work even when no prior bounded window exists. No missing
metadata can establish new admission. A mismatched or unknown original remains
held. The separate shared-tab database is not migrated by this mode.
The standalone journey must restore an actual native custom-format archive to
a fresh database, execute the documented CLI/UI after a prompted shell update,
verify both a missing original and a positive lost-response receipt, retain
newer drafts after cold reopen, and demonstrate no mutations or replication
against the restored owner. Actual backup selection, fresh authority admission,
replication rebootstrap, and operational data repair remain operator-owned.
No complete recovery qualification is claimed until exact-head CI passes.

## Resulting-main delivery checkpoint — 2026-12-13

PRs #25, #26 and #27 are merged; the [release and executed profile matrix](../integration/qualification.md#released-030-and-exact-main-qualification-2026-12-13)
binds the completed D13–D16, D17a and Linux/portable D17b profiles to the
0.3.0 publication and resulting-main artifacts. R0 is complete. Native
Windows/macOS Electron and native Android/iOS remain separate unqualified
D17 platform work; production adoption and operations are not library evidence.
