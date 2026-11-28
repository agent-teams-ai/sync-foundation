# Sync Foundation

Reusable, offline-first synchronization foundation for Agent Teams and other
applications. One neutral library, independently consumable client/server
adapters, existing open-source synchronization engines, and explicit product
ownership.

## Current status

Private candidate runtime package; Node/SQLite and PostgreSQL/PowerSync
qualification passed on the preceding implementation. No npm release or
product adoption yet. The owned [FMS profile](architecture/foundation/feature-modules.json)
is checked by the candidate's native gates; central admission is separate. First target: real self-hosted PowerSync + PostgreSQL,
durable offline intent and authorized projection, independent Node/Chromium
Hosts. Fully Local products retain their independent authority.

## Start here

| Purpose | Document |
| --- | --- |
| Design and implementation order | [Initial implementation plan](docs/plans/initial-implementation-plan.md) |
| First component and PowerSync implementation sequence | [First relational profile](docs/architecture/first-relational-profile.md) |
| SDK, public exports, developer experience and multi-language tooling | [SDK design](docs/integration/sdk-design.md) |
| Repository admission, FMS/CMS, shared tooling, LMU | [BOOTSTRAP](BOOTSTRAP.md) |
| Architecture readiness and future library adoption | [Consumer readiness](docs/integration/consumer-readiness.md) |
| Agent instructions | [AGENTS](AGENTS.md) |

The broader ecosystem design and engine comparison are in
[organization proposal #475](https://github.com/agent-teams-ai/.github/pull/475).
This repository owns its implementation plan; existing product contracts,
organization standards and upstream library owners retain authority.

The first library artifact can be consumed privately after exact packed
qualification. Public npm publication is a separate tracked release milestone.
