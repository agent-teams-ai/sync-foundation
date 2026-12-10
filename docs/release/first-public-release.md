# First public Sync Foundation release

The selected initial coordinate is `@agent-teams/sync-foundation@0.1.0`.
It was published on 2026-12-02 with `latest` pointing to `0.1.0`.
The registry tarball is byte-identical to the qualified archive (SHA-256
`859380ff69d1111a8fba05b9f0eaa111a86f8b91593bfeed595531c9d7ee6ccc`).
An independent clean installation and `npm audit signatures` verified the
signed provenance subject, source commit
`5d5ec069a49e963d716b91ed40e80b814917070a`, and the qualification workflow;
the publishing invocation was [run 46968086594, attempt 2](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46968086594/attempts/2).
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
inventories. The publishing job is deliberately manual: it requires a
`workflow_dispatch` on `main` with boolean input `publish: true`, repository
variable `SYNC_NPM_RELEASE_ENABLED=true`, successful qualification for the exact
main commit, the corresponding admission and CodeQL checks, and the exact
archive digest. It publishes through npm trusted publishing only after that
explicit dispatch. A previously published version
must have matching integrity; a mismatch or a registry error fails closed.

The first package was bootstrapped with a temporary staged prerelease because
npm requires a package to exist before configuring a trusted publisher. Its
staging record was rejected after `0.1.0` became public, and the temporary
`0.0.0-stage` placeholder was removed. `latest` points to `0.1.0`. Do not treat a
staged or failed attempt as a release or blindly retry an uncertain publish.

The 2026-12-09 source successor adds internal portable contracts and direct
PostgreSQL read/watch qualification, but is not included in the already
published 0.1.0 archive. D9 prepares a separate 0.2.0 source candidate. The manual publisher fails
closed if an altered archive is presented for an already-published version.
Do not dispatch publication for this source successor at 0.1.0. To publish 0.2.0,
use the existing workflow on qualified main with `publish: true` and
`version: 0.2.0` after release approval; the version must match the packed
manifest. Both native and direct no-WAN jobs must pass before publication.
The candidate does not establish a registry write or signed provenance.

For each subsequent release, verify registry version, archive integrity, signed
provenance and source/workflow binding, then install the exact registry version
in a clean external consumer. Migrate private archive consumers to an exact
registry pin only after those checks. Keep request IDs, receipts, native queues,
account/target partitions, and durable data intact during migration. Product
adoption and production operational qualification remain separate work.
