# Native PowerSync qualification candidate

This disposable fixture combines the upstream SQLite queue, a PostgreSQL command
receipt transaction, an HTTP authority and self-hosted PowerSync. It is a test
Host for the SDK contract, not a production authorization provider.

The existing test routes exercise four independent boundaries:

- `test`: queue reopening, unknown outcome retention, actual `SIGKILL` after
  committed enqueue, bounded native queue admission, saved schema compatibility,
  recovery between durable receipt and queue completion, and a separately wired
  template Host using Get Modular and a native SQLite authority.
- `test:replication`: two real replicas converge after a lost post-commit
  acknowledgement; a changed payload cannot reuse the request identity; a
  terminal revision conflict permits following work; offline commands cannot
  regain revoked ownership or resurrect a deleted row.
- `test:browser`: real Chromium OPFS reopening and authenticated stream isolation;
  switching accounts in one browser storage partition retains each account's
  queue, receipts and projection separately.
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

New native command payloads store schema version 1. The only supported legacy
shape has the same validated fields with an absent/null version; actual saved
legacy SQLite data is reopened and uploaded by the new schema in the test.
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

Process termination is distinct from power loss and disk corruption. Browser
reopening does not claim offline app-shell caching, eviction recovery, mobile
support or isolation against a malicious Host. Row ownership is the disposable
receiver's access grant; the tests do not certify a production identity provider.
Report actual Node/PostgreSQL/Chromium results and central admission separately.
