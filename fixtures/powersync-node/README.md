# Native and installed-web PowerSync qualification

This disposable fixture combines the upstream SQLite queue, a PostgreSQL command
receipt transaction, an HTTP authority and self-hosted PowerSync. It is a test
Host for the SDK contract, not a production authorization provider.

To run the ordinary frontend/backend outside the SDK workspace, follow the
[canonical first-app walkthrough](../../docs/integration/offline-client-quickstart.md).
D12 exports the maintained runtime source closure from this directory; the
standalone app and qualification share that source, not copied implementations.
The app's full-stream command/receipt profile has no bounded retention/restore
admission guarantee. The stronger test profiles below retain their separate scope.
Edit the owning runtime source here and qualify the exported consumer after a
change; do not hand-edit a generated export as a second repository implementation.

The existing test routes exercise four independent boundaries:

- `test`: queue reopening, unknown outcome retention, actual `SIGKILL` after
  committed enqueue, bounded native queue admission, saved schema compatibility,
  recovery between durable receipt and queue completion, Notes draft CAS and
  immutable repeated admission, rejected local commits, current-access
  observation, and a separately wired Template authoring Host using Get Modular
  and a native SQLite authority.
- `test:replication`: two real replicas converge after a lost post-commit
  acknowledgement; a changed payload cannot reuse the request identity; a
  terminal revision conflict permits following work; offline commands cannot
  regain revoked ownership or resurrect a deleted row.
- `test:browser`: actual production builds, installed shell/worker/WASM precache,
  whole-process Chromium restart with network disabled before navigation,
  durable draft recovery, prompted v1-to-v2 update, rejected storage writes,
  explicit conflict resolution, timed expiry/revocation and authenticated stream
  isolation. Switching accounts in one browser storage partition retains each
  account's queue, receipts and projection separately.
- The repository's packed/LMU routes exercise artifact installation and finite
  compatible replacement separately from the PowerSync network session.

The notes Host owns one database handle per account, with multi-tab writers
excluded. Admission refuses concurrent calls and checks the public native queue
count and command batch before each transaction: at most eight pending commands,
one immutable pending command per resource, UUID identities, a positive safe
integer revision and 256 UTF-16 title code units. Saturation or a refused second
command for the same resource
preserves already admitted work and leaves queue inspection, close/reopen and
upload drain available; no parallel queue or retry scheduler is added.

The feature-owned `NotesClient` keeps local draft revision, original admission,
terminal receipt and observed projection distinct. Saving D2 while D1 is pending
does not edit D1's payload; D1 settlement cannot delete or rebase D2. Repeating
the same admitted draft revision returns its original request identity after
settlement and reopen. A native queue-completion notification updates available
actions without requiring a network status event. Notes permits eight live
drafts, while retained settled receipt/admission history is not bounded by that
limit. Template independently owns a create-only contract, one mutable draft and
eight retained creations. Neither feature API is a universal SDK domain model.

The original qualification profile stores native command schema version 1. Its
supported legacy shape has the same validated fields with an absent/null
version; actual saved legacy SQLite data is reopened and uploaded in that
profile. The explicitly selected bounded recovery profile stores command format
2 with an immutable original deadline and authority incarnation. It preserves a
legacy command unchanged and holds it unless a matching retained full receipt
can settle the original outcome; refresh never fabricates missing provenance.
Command format and saved-draft format are separate compatibility boundaries.
Unknown future versions remain in the original native queue with their draft,
without an authority call, receipt or completion. This is one explicit saved
command compatibility rule, not a general migration framework.

The frozen lock and immutable service image originate from the
[first native qualification](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46141997075).
Every changed graph or test requires current-source verification. The package
extension supplies the upstream shared-internals 1.6.0 missing cross-fetch 4.1.0
declaration dependency; strict checking remains enabled. Compilation uses Stack
Toolchain rather than a fixture-owned TypeScript version.

The Chromium fixture declares the untyped `FacadeVFS.js` import referenced by
PowerSync Web 2.7.0 as an ambient class extending the upstream typed `Base`.
Its prototype methods match the pinned
[WA-SQLite 2.0.10 runtime](https://github.com/powersync-ja/wa-sqlite/blob/v2.0.10/src/FacadeVFS.js).
There is no runtime shim, `any`, or `skipLibCheck`; remove this fixture declaration
when the upstream package supplies it.

The browser must first install the application online. Its finite Workbox
precache contains the emitted shell, database worker and WASM; it has no runtime
cache for credential/command responses and no second background upload queue.
Offline restart reuses the installed persistent profile. The supported update
is an actual v1-to-v2 build/schema transition, not an arbitrary migration claim.
The Host fences closing/opening and credential generations. Known expiry or
receiver denial blocks protected facade access across reopen; a failed network
request alone does not revoke a still-valid cached lease. TEST credentials are
memory-only, and the cached scope/expiry record is a cooperative local policy.

The bounded recovery profile adds actual receipt-retention and restore journeys
to `test:replication`: two disposable PostgreSQL databases, a real `pg_dump`
archive taken before a lost-acknowledgement command, and restoration into a
closed-admission authority with a new incarnation. It checks original command
expiry, separate full-result and reuse-guard horizons, receipt-only completion,
retained unknown FIFO custody and newer drafts. No copied rows substitute for
the database restore. Its isolated projection seed uses the public test Host
boundary; it does not establish restored PowerSync stream continuity.

The bounded Chromium journey uses a separate fresh persistent profile and real
cold restarts. It checks retained drafts and pending commands, explicit Check
and Resume, current HTTP denial, generation fencing, and sticky hold with an
empty FIFO. A real SQLite `query_only` failure prevents hold persistence and
graceful close; the Host retains its database and failed cleanup until storage
repair and explicit Retry closing succeed. The original profile still runs its
full PowerSync stream, installed-shell and saved-draft update journey. These
profiles have distinct assertions and neither certifies production IAM,
independent authority continuity or automatic replay after restore.

Process termination is distinct from power loss and disk corruption. Eviction
recovery, hostile device owners, mobile and multiple-tab writers are outside the
profile. Row ownership is the disposable receiver's access grant; the tests do
not certify a production identity provider. Report actual current-source
Node/PostgreSQL/Chromium results and central admission separately. See the
[qualification record](../../docs/integration/qualification.md) and
[developer quickstart](../../docs/integration/offline-client-quickstart.md).
