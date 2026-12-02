# Sync Foundation (private candidate)

A small embedded SDK with independent portable, PowerSync and Get Modular
entries. The consumer owns its schema, command decoder, current authorization,
terminal receipt policy and durable receipt store. The SDK uses the existing
PowerSync FIFO transaction and completes it only after owner submission and
durable receipt persistence. A thrown submission or persistence error leaves the
original queue entry available for replay. No second queue, database or server.

The first qualified profile uses one allowlisted insert per transaction.
The host retains its current scope until upload finishes; account switching,
exclusive uploader handoff and LMU live replacement require separate lifecycle
qualification. This candidate is private, not an npm release or production
admission. The root entry requires neither PowerSync nor Get Modular.

For contract-only ownership, import `CommandUpload` and `PendingUpload` from
`@agent-teams/sync-contracts`, which installs without this implementation. The root
keeps the existing type re-exports. This package declares the contract dependency
so its declarations resolve in an ordinary consumer.

## Public entries

| Entry | Capability |
| --- | --- |
| `@agent-teams/sync-foundation` | `settleUpload` and its portable owner ports |
| `@agent-teams/sync-foundation/powersync` | `createPowerSyncUploader`, `createPowerSyncConnector` and the typed unsupported-transaction refusal |
| `@agent-teams/sync-foundation/get-modular` | `createPowerSyncGroup`, typed connector contract/capabilities and the same refusal identity for Host assembly |

`UnsupportedCommandTransactionError` exposes the stable code
`sync.command-upload.unsupported-transaction` and a structural reason:
`cardinality`, `table`, `operation` or `missing-payload`. It contains no command
payload or credentials. A refused transaction remains pending without owner
submission or queue completion. Classify the reason through either adapter
entry; do not parse exception prose, discard the queue head or create a new
request identity. Feature validation and business outcomes remain owner-defined.

## Runnable private quickstart

From the repository, use its exact Node/pnpm pins, run `pnpm install
--frozen-lockfile`, `pnpm build`, then `pnpm test:packed`. This builds the contract and implementation archives
and installs them into isolated consumers. The direct local example uses a
file-backed SQLite command/receipt transaction without PowerSync or Get Modular;
the note and independent template Hosts use the actual adapter exports.
`pnpm test:packed:services` adds the PostgreSQL/PowerSync and Chromium journeys
with the documented disposable service fixture.

The complete fixture and lifecycle guide lives in
`docs/integration/qualification.md` of the source repository. The adjacent
`offline-client-quickstart.md` and `offline-client-contracts.md` explain the
feature-owned Notes/Template authoring APIs, scope and user-visible states;
those reference factories are not universal SDK package exports. Successful hosted
qualification retains the private tarball with source/lock/input identities and
installed-file hashes. Select that exact artifact and qualified profile when
adopting the candidate; publication and product integration have their own gates.
