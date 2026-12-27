# Sync Foundation

A small embedded SDK with independent portable, PowerSync and Get Modular
entries. The consumer owns its schema, command decoder, current authorization,
terminal receipt policy and durable receipt store. The SDK uses the existing
PowerSync FIFO transaction and completes it only after owner submission and
durable receipt persistence. A thrown submission or persistence error leaves the
original queue entry available for replay. No second queue, database or server.

The first qualified profile uses one allowlisted insert per transaction.
The host retains its current scope until upload finishes; account switching,
exclusive uploader handoff and LMU live replacement require separate lifecycle
qualification. A package release does not establish production admission.
The root entry requires neither PowerSync nor Get Modular.

For an independently runnable Notes frontend/backend, use the repository's
[canonical first-app walkthrough](https://github.com/agent-teams-ai/sync-foundation/blob/main/docs/integration/offline-client-quickstart.md).
The exported application owns its schema, HTTP authority, UI, credentials and
storage lifecycle; those reference factories are not SDK exports. The first-app
profile covers ordinary offline command delivery against a stable owner, not
bounded receipt retention or database-restore continuity.

Settlement captures the supplied command value once and passes that same value
to submission and receipt persistence. The caller retains ownership of its
contents and scope. PowerSync options supplied as ordinary methods receive the
original options object as their receiver for decoding, submission, receipt
persistence and credential fetch.

## Installation

For a source candidate use its exact source-bound qualified SDK archive. The
0.5.0 forward TEST candidate targets GM 0.9 and derives from the 0.4.0 D19
contract. It is separate from published releases. Do not infer publication
from its source manifest:

```sh
npm install --save-exact ./sync-foundation.tgz
```

## Portable contracts

The qualified source successor adds the type-only entry
`@agent-teams/sync-foundation/contracts`, which exports `CommandUpload` and
`PendingUpload` without loading an implementation or an optional engine. This
subpath is not present in the historical 0.1.0 registry artifact. The 0.2.0
and 0.3.0 releases have been verified. The type-only entry is:

```ts
import type { CommandUpload, PendingUpload } from "@agent-teams/sync-foundation/contracts";
```

The source workspace also keeps `@agent-teams/sync-contracts` as a private,
independently packable contract artifact for its contract-only qualification.
It is not a runtime dependency and is not required when installing the public SDK.

Install the optional `@powersync/common` peer when using the PowerSync entry;
the Get Modular entry also requires `@get-modular/assembly`. Use versions
compatible with the peer ranges in the package manifest.

The 0.5 forward cohort uses Core/Assembly `^0.9.0`, Resources `^0.3.0` and,
for the optional live entry, LMU `0.6.0`. Keep the 0.4 cohort for GM 0.8;
its peer range is not extended across the new GM minor. The GM implementation
entry exposes resource-aware preparation types, so install Resources with that
entry even for a pure selection; it creates no Resources owner for a pure entry.
Portable and inert contract entries retain their separate peer closures.

`prepareSyncUpload` keeps a statically pure selection scope-free. A scoped entry
or a real pure/scoped union requires the Host's native Resources facet. Pass a
raw factory and `scoped` as the third argument to `implement`; do not pre-wrap
it. The live loader still returns `{ entry, host }`. LMU remains the sole attempt
owner, and the existing adapter passes that same owner's scope and signal.
Do not erase the entry scope type or create another owner to satisfy the type.

## Public entries

| Entry | Capability |
| --- | --- |
| `@agent-teams/sync-foundation` | `settleUpload` and its portable owner ports |
| `@agent-teams/sync-foundation/contracts` | Type-only neutral ports; no engine or private package required |
| `@agent-teams/sync-foundation/powersync` | `createPowerSyncUploader`, `createPowerSyncConnector`, routed command owner composition and the typed unsupported-transaction refusal |
| `@agent-teams/sync-foundation/get-modular` | Single/routed connector entries and groups, typed connector contract and refusal identity for Host assembly |
| `@agent-teams/sync-foundation/get-modular/contracts` | Inert connector descriptor and capability types; no uploader implementation import |
| `@agent-teams/sync-foundation/live` | Optional finite LMU preparation over one borrowed database and selected GM entry |

`UnsupportedCommandTransactionError` exposes the stable code
`sync.command-upload.unsupported-transaction` and a structural reason:
`cardinality`, `table`, `operation` or `missing-payload`. It contains no command
payload or credentials. A refused transaction remains pending without owner
submission or queue completion. Classify the reason through either adapter
entry; do not parse exception prose, discard the queue head or create a new
request identity. Feature validation and business outcomes remain owner-defined.

## Multiple command owners on one native FIFO

For a fixed Host scope, use `createPowerSyncCommandRoute` to bind each feature's
typed `PowerSyncUploadOptions` and `createRoutedPowerSyncConnector` to compose
the routes with one credential provider. The optional Get Modular equivalent
is `createRoutedPowerSyncGroup`, providing the same connector contract.

```ts
import {
  createPowerSyncCommandRoute,
  createRoutedPowerSyncConnector,
} from "@agent-teams/sync-foundation/powersync";

// notesOptions and templateOptions are feature-owned typed upload options.
// Each owns its decoder, authority and durable receipt mapping.
const connector = createRoutedPowerSyncConnector({
  routes: [
    createPowerSyncCommandRoute(notesOptions),
    createPowerSyncCommandRoute(templateOptions),
  ],
  fetchCredentials: () => host.fetchCredentials(),
});
```

One connector per database reads only the FIFO head, routes by its allowlisted
table, and retains the head on a thrown owner or receipt failure. Route tables
must be unique and nonempty. Each transaction still admits exactly one insert;
unknown tables, mixed or multi-insert transactions and unsupported operations
refuse without acknowledging. Keep the database and queue outside replacement
generations, and use the same scope-bound connector until in-flight work ends.
Feature admission limits and multi-tab writer coordination are not provided by
the routing mechanism. The standalone Notes UI remains a single-feature example.
See the [D13 plan](https://github.com/agent-teams-ai/sync-foundation/blob/main/docs/plans/remaining-standalone-profiles-plan.md)
and qualification record for the exact installed mixed-owner result; no new
profile is supported merely because its API exists.

## Qualification quickstart

From the repository, use its exact Node/pnpm pins, run `pnpm install
--frozen-lockfile`, `pnpm build`, then `pnpm test:packed`. This builds the public SDK archive and the private contracts qualification archive,
then installs each into isolated consumers. The direct local example uses a
file-backed SQLite command/receipt transaction without PowerSync or Get Modular;
the note and independent template Hosts use the actual adapter exports.
`pnpm test:packed:services` adds the PostgreSQL/PowerSync and Chromium journeys
with the documented disposable service fixture.

The [qualification guide](https://github.com/agent-teams-ai/sync-foundation/blob/main/docs/integration/qualification.md)
owns maintainer commands and exact execution evidence. The
[client contracts](https://github.com/agent-teams-ai/sync-foundation/blob/main/docs/integration/offline-client-contracts.md)
explain feature-owned Notes/Template APIs, scope and user-visible states.
Successful hosted
qualification retains the tarball with source/lock/input identities and
installed-file hashes. Select that exact artifact and qualified profile when
adopting the candidate; publication and product integration have their own gates.

## Optional finite live preparation (0.4.0 candidate)

For a reusable static assembly, call `prepareSyncUpload(assemblyFor<SyncHostCapabilities>())`
from the optional GM entry, then run with `inputs: { host: { [PowerSyncHostContract.id]: options } }`.
The stable `routedPowerSyncEntry` declares a required borrowed Host input:
typed routes created by `createPowerSyncCommandRoute` and a credential port.
Different runs supply different owner ports; the prepared graph holds neither.
The older option-bound groups remain the published 0.3.0 fixed-host compatibility route.

The Host constructs one `createSyncPreparation(database, load)` for its sole
admitted uploader. The corrected unpublished 0.4.0 loader returns a compatible
already-admitted entry and its borrowed inputs: `{ entry: routedPowerSyncEntry, host: options }`.
The same declared-input root constructs the selected connector in the LMU
Resources scope. Provide the native LMU compatibility,
authority and initial generation ports. Use the existing LMU operation handles
and reconciliation; no SDK-owned publication/permission policy is introduced.

A `fetch-credentials` invocation selects the current generation. An `upload`
invocation holds the original generation and borrowed database through actual
completion. Concurrent upload returns `{ kind: "busy" }`; it does not complete
or acknowledge a native queue entry. LMU, GM and Resources are optional peers.
The 0.5 candidate uses LMU 0.6.0, Resources 0.3.0 and Get Modular 0.9.0 on
Node 26.12.1 in this reference. Published 0.3.0 users follow their existing
package guide. Do not pass this operation adapter as an automatic
network reconnect mechanism. It does not qualify hot replacement of an
already-connected PowerSync worker or arbitrary native/mobile products.
For the connected profile, `createConnectedSyncConnector(database, runtime, readCurrentGeneration)` exposes
one stable PowerSync callback surface backed by the finite LMU invocation port.
A busy, refused or failed invocation throws to the existing upstream retry
owner; it does not acknowledge the queue or start a timer. Use only the same
borrowed database and an already-admitted Host. The synchronous generation
reader must observe the existing canonical owner head; a delayed response
from the old generation is refused rather than handed to the worker. The
receiver still checks current authority. This does not revoke a token already
issued to a network stream; token lifetime/revocation remains Host policy. The connected native qualification is a D19 candidate;
shared browser worker and process-loss recovery require separate evidence.
See the [D18 scope](https://github.com/agent-teams-ai/sync-foundation/blob/main/docs/plans/sync-live-composition-alignment.md).
