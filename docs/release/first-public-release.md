# First public Sync Foundation release

The selected initial coordinate is `@agent-teams/sync-foundation@0.1.0`.
The repository and its history are public. The owner selected Apache-2.0 and
`Copyright 2026 iliya`; the package contains the license and notice. Earlier
preflight proposals are historical and do not select the unscoped coordinate.

The package exposes the portable root and optional `powersync` and `get-modular`
entries. It contains compiled JavaScript, declarations, README, changelog,
license, and notice; it does not bundle the reference Hosts, database, native
binaries, browser worker, fixtures, or third-party runtime packages. Optional
peer versions and qualified platforms are described in the package README.

The qualification workflow packs the actual candidate, installs that archive
in isolated Hosts, runs the native, PostgreSQL/PowerSync and Chromium journeys,
and retains the archive, source binding, SHA-256 and separate SDK/source SPDX
inventories. A separate publishing job in the same qualification workflow
requires its successful qualification job for the current `main`, the
corresponding admission and CodeQL checks, and the exact archive digest. It
publishes through npm trusted publishing only when repository
variable `SYNC_NPM_RELEASE_ENABLED` is `true`. A previously published version
must have matching integrity; a mismatch or a registry error fails closed.

For the first package, configure the trusted publisher only after the release
workflow is on `main` and the final qualification has passed. npm requires a
package to exist before configuring that relationship; staging a new package
creates a public `0.0.0-stage` placeholder. Inspect and reconcile that exact
provider state before activating the workflow. Do not treat a staged or failed
attempt as a published release or blindly retry an uncertain publish.

After publication, verify registry version, archive integrity, signed provenance
and source/workflow binding, then install the exact registry version in a clean
external consumer. Migrate existing private archive consumers to an exact
registry pin only after those checks. Keep request IDs, receipts, native queues,
account/target partitions, and durable data intact during migration. Product
adoption and production operational qualification remain separate work.
