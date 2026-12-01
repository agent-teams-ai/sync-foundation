# Sync Foundation

Reusable, offline-first synchronization foundation for Agent Teams and other
applications. One neutral library with a portable command-settlement API,
optional PowerSync and Get Modular entries, existing open-source engines, and
explicit product ownership.

## Current status

Private TEST candidates with an independent contract package and an implementation
with portable, PowerSync and optional Get Modular exports. The qualification route
builds both archives and installs them
into independent note and template Hosts, then exercises native SQLite,
PostgreSQL/PowerSync, Chromium OPFS, process-crash recovery and a bounded LMU
replacement. See the [qualification guide](docs/integration/qualification.md)
for actual commands, evidence and limits; source presence is not a passing run.

The owned [FMS profile](architecture/foundation/feature-modules.json) is checked
by the native gates. The central bootstrap caller is pinned to an accepted
immutable checker revision; the [qualification guide](docs/integration/qualification.md)
and exact-head [PR checks](https://github.com/agent-teams-ai/sync-foundation/pull/10/checks)
distinguish configuration recognition from actual execution. No npm release or
product adoption is claimed. Fully Local products retain their independent
authority.

## Start here

| Purpose | Document |
| --- | --- |
| Build or extend an SDK using the required shared route | [Universal SDK adoption](docs/integration/universal-sdk.md) |
| Fully Local decision and its history | [ADR-0003](docs/decisions/0003-local-authority-and-sdk-engineering.md) |
| Connect a feature and present offline states | [Offline client quickstart](docs/integration/offline-client-quickstart.md) |
| Durable authoring contracts and current delivery | [Client contracts](docs/integration/offline-client-contracts.md) and [delivery plan](docs/plans/offline-client-contracts-plan.md) |
| Design and implementation order | [Initial implementation plan](docs/plans/initial-implementation-plan.md) |
| First component and PowerSync implementation sequence | [First relational profile](docs/architecture/first-relational-profile.md) |
| SDK, public exports, developer experience and multi-language tooling | [SDK design](docs/integration/sdk-design.md) |
| Repository admission, FMS/CMS, shared tooling, LMU | [BOOTSTRAP](BOOTSTRAP.md) |
| Architecture readiness and future library adoption | [Consumer readiness](docs/integration/consumer-readiness.md) |
| Runnable SDK qualification, exact private artifacts and supported scope | [Qualification guide](docs/integration/qualification.md) |
| Agent instructions | [AGENTS](AGENTS.md) |

The broader ecosystem design and engine comparison are in
[organization proposal #475](https://github.com/agent-teams-ai/.github/pull/475).
This repository owns its implementation plan; existing product contracts,
organization standards and upstream library owners retain authority.

The first library artifact can be consumed privately after exact packed
qualification. Public npm publication is a separate tracked release milestone.
