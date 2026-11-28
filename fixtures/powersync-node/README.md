# Native PowerSync qualification candidate

This isolated test fixture (not a published or admitted production package) uses the upstream native SQLite queue, a PostgreSQL command receipt transaction, an HTTP authority and the self-hosted PowerSync service. It tests reopening, unknown outcome preservation, lost post-commit acknowledgement, same-request replay, revision conflict and two-replica convergence.

The lock was generated and the exact service image resolved on [the first passing native qualification](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46141997075). The follow-up commits freeze both inputs and require a new run on the committed graph. The narrow package extension supplies the upstream shared-internals 1.6.0 missing cross-fetch 4.1.0 declaration dependency; strict checking stays enabled. The single-owner projection is deliberately not a tenant-isolation or production authorization proof. The fixture does not qualify browser/mobile, crash/power loss, production integration, FMS admission or general native SDK tooling.

The native client version and service configuration follow the upstream PowerSync Node SDK and self-hosted examples. Toolchain compilation uses Stack Toolchain rather than a fixture-owned TypeScript version.

The Chromium fixture carries an exact, fixture-only declaration for the untyped
`FacadeVFS.js` subpath referenced by PowerSync Web 2.7.0. The runtime class and
JSDoc are present in WA-SQLite 2.0.10; no runtime shim, `any`, or `skipLibCheck`
is introduced. Remove the declaration when the upstream package provides it.
