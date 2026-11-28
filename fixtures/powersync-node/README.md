# Native PowerSync qualification candidate

This isolated test fixture (not a published or admitted production package) uses the upstream native SQLite queue, a PostgreSQL command receipt transaction, an HTTP authority and the self-hosted PowerSync service. It tests reopening, unknown outcome preservation, lost post-commit acknowledgement, same-request replay, revision conflict and two-replica convergence.

The first runner-generated lock is candidate evidence; commit it before treating frozen installation as qualified. The service tag is resolved to a digest at qualification. The single-owner projection is deliberately not a tenant-isolation or production authorization proof. The fixture does not qualify browser/mobile, crash/power loss, production integration, FMS admission or general native SDK tooling.

The native client version and service configuration follow the upstream PowerSync Node SDK and self-hosted examples. Toolchain compilation uses Stack Toolchain rather than a fixture-owned TypeScript version.
