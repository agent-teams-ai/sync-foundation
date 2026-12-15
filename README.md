# Sync Foundation

Reusable, offline-first synchronization foundation for Agent Teams and other
applications. One neutral library with a portable command-settlement API,
optional PowerSync and Get Modular entries, existing open-source engines, and
explicit product ownership.

## Current status

The published `@agent-teams/sync-foundation@0.3.0` package provides portable
command settlement, a type-only contracts entry, and optional PowerSync and
Get Modular exports, including routed feature-owner uploads. The internal
contracts package remains private. The [release and qualification record](docs/integration/qualification.md#released-030-and-exact-main-qualification-2026-12-13)
binds the registry archive to the tested source and lists the supported profiles.
The qualification route builds both archives and installs them
into independent note and template Hosts, then exercises native SQLite,
PostgreSQL/PowerSync, Chromium OPFS, process-crash recovery and a bounded LMU
replacement. See the [qualification guide](docs/integration/qualification.md)
for actual commands, evidence and limits; source presence is not a passing run.
The [D12 plan](docs/plans/standalone-developer-experience-plan.md) owns the
standalone frontend/backend walkthrough and developer/agent integration path.
The merged [D11 delivery](https://github.com/agent-teams-ai/sync-foundation/pull/23#issuecomment-7626396038)
is its qualified baseline; later changes require their own exact-source evidence.

The owned [FMS profile](architecture/foundation/feature-modules.json) is checked
by the native gates. The central bootstrap caller is pinned to an accepted
immutable checker revision; the [qualification guide](docs/integration/qualification.md)
and source-bound [D11 checks](https://github.com/agent-teams-ai/sync-foundation/pull/23#issuecomment-7626396038)
distinguish configuration recognition from actual execution. The 0.1.0 and
0.2.0 releases remain immutable; product adoption and subsequent releases
retain their own gates. Fully Local products retain their independent authority.

## Start here

| Purpose | Document |
| --- | --- |
| Run the standalone Notes frontend and backend | [Canonical first-app walkthrough](docs/integration/offline-client-quickstart.md) |
| Build or extend an SDK using the required shared route | [Universal SDK adoption](docs/integration/universal-sdk.md) |
| Run development commands through the shared process mechanism | [node-or-bun guidance](AGENTS.md#development-process-execution) |
| Architecture decision index | [Accepted decisions](docs/decisions/README.md) |
| Fully Local decision and its history | [ADR-0003](docs/decisions/0003-local-authority-and-sdk-engineering.md) |
| Wire a new feature/backend and preserve ownership | [Consumer integration checklist](docs/integration/consumer-readiness.md) |
| Understand durable authoring, visible states and recovery | [Client contracts](docs/integration/offline-client-contracts.md) |
| Design and implementation order | [Initial implementation plan](docs/plans/initial-implementation-plan.md) |
| First component and PowerSync implementation sequence | [First relational profile](docs/architecture/first-relational-profile.md) |
| SDK, public exports, developer experience and multi-language tooling | [SDK design](docs/integration/sdk-design.md) |
| Common SDK engineering profile and actual adoption evidence | [Universal SDK embedded profile adoption](docs/integration/sdk-design.md#8-universal-sdk-embedded-profile-adoption) |
| Repository admission, FMS/CMS, shared tooling, LMU | [BOOTSTRAP](BOOTSTRAP.md) |
| Architecture readiness and future library adoption | [Consumer readiness](docs/integration/consumer-readiness.md) |
| Runnable SDK qualification, exact packed artifacts and supported scope | [Qualification guide](docs/integration/qualification.md) |
| Current standalone developer experience work | [D12 plan](docs/plans/standalone-developer-experience-plan.md) and [D11 baseline](docs/plans/offline-sdk-boundary-completion-plan.md) |
| Agent instructions | [AGENTS](AGENTS.md) |

The broader ecosystem design and engine comparison are in
[organization proposal #475](https://github.com/agent-teams-ai/.github/pull/475).
This repository owns its implementation plan; existing product contracts,
organization standards and upstream library owners retain authority.

For an SDK consumer, pin the verified published version:
`npm install --save-exact @agent-teams/sync-foundation@0.3.0`.
Use the exact exported archive and frozen lock for the standalone Notes example.
Native Windows/macOS Electron, native mobile, production packaging/Identity
and real product adoption require separate qualification.

## Paradev implementation reference (2026-12-02; advisory)

[Central source-pinned research dossier](https://github.com/agent-teams-ai/engineering-research/blob/bac02d07ee3bce3a0b4b2efd318ce0510c9597e7/docs/competitors/competitor-watchlist.md#paradev-targeted-source-audit-2026-12-02) (PD-02, PD-10, PD-11). Journal epochs and cursors, explicit replay/reset, local-to-remote chat sync, reconnect and cross-device continuation are reference patterns. Preserve product-owned authority and qualify offline launch, conflicts, deletion, queue recovery and isolation separately; a chat transport is not a full offline-first proof.

Reference only: inspected source and documented claims, no executed competitor benchmark or adoption. Reconcile current owner evidence, existing contracts and counterexamples before considering a change; no new implementation is authorized by this link.
