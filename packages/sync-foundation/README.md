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

## Public entries

| Entry | Capability |
| --- | --- |
| `@agent-teams/sync-foundation` | `settleUpload` and its portable owner ports |
| `@agent-teams/sync-foundation/powersync` | `createPowerSyncUploader` and `createPowerSyncConnector` using the native transaction |
| `@agent-teams/sync-foundation/get-modular` | `createPowerSyncGroup`, typed connector contract and capabilities for actual Host assembly |

## Runnable private quickstart

From the repository, use its exact Node/pnpm pins, run `pnpm install
--frozen-lockfile`, `pnpm build`, then `pnpm test:packed`. This builds one archive
and installs it into isolated consumers. The direct local example uses a
file-backed SQLite command/receipt transaction without PowerSync or Get Modular;
the note and independent template Hosts use the actual adapter exports.
`pnpm test:packed:services` adds the PostgreSQL/PowerSync and Chromium journeys
with the documented disposable service fixture.

The complete fixture and lifecycle guide lives in
`docs/integration/qualification.md` of the source repository. Successful hosted
qualification retains the private tarball with source/lock/input identities and
installed-file hashes. Select that exact artifact and qualified profile when
adopting the candidate; publication and product integration have their own gates.
