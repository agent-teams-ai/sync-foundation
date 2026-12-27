# Repository instructions

**Live-update-first:** before applicable module design, implementation or review, read the [organization rule and maintained executable examples](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md#live-update-first-start-here). Check the current example sources and qualification status before copying them; use LMU only for qualified target profiles and keep any temporary fallback explicit in the owning plan/ADR.

Start with [initial implementation plan](docs/plans/initial-implementation-plan.md)
and [BOOTSTRAP](BOOTSTRAP.md). Follow the owner-assigned scope.
Before planning, implementing or reviewing read the organization
[Engineering Quality Standard](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md),
[Universal SDK engineering standard](https://github.com/agent-teams-ai/.github/blob/main/docs/universal-sdk-standard.md),
[repository admission](https://github.com/agent-teams-ai/.github/blob/main/docs/repository-admission.md#new-repository-bootstrap),
[ecosystem vision](https://github.com/agent-teams-ai/.github/blob/main/docs/architecture/ecosystem-vision.md),
[backend reference](https://github.com/agent-teams-ai/.github/blob/main/docs/backend-stack.md)
and [authorship policy](https://github.com/agent-teams-ai/.github/blob/main/GOVERNANCE.md#commit-and-pull-request-authorship).

Use Clean Architecture, SOLID, DDD ownership, DRY, full immutable FMS v1.1,
reviewed Get Modular CMS and applicable Foundation/Stack contracts. Keep
portable contracts free of engine/Host imports. Use upstream engines behind
narrow feature-owned ports; no universal sync entity, second retry queue or
speculative module. Use LMU at qualified replacement boundaries; never make
a data store/queue owned by the replacement generation. See plan for scope.
New maintained JS-runtime code uses strict TypeScript, including tests/tools.
Choose latest eligible compatible shared versions through the actual
catalog/Stack and owner admission; pin native locks, not moving tags.
Use actual owner schemas and scaffolding; do not bypass central gates.

The candidate has a real FMS/CMS/source/format/quality profile and native
`pnpm check` gate. Read [qualification](docs/integration/qualification.md)
for its installed-artifact journeys and remaining admission boundaries.
While editing, run `pnpm check:changed` for native Foundation changed-file routing.
Before handoff run `pnpm check:fast` (build and repository-wide static gates),
and before delivery run the authoritative `pnpm check` with all existing
qualification journeys. Changed-file feedback is not a replacement for full CI.
Prefer a few real E2E journeys over decorative unit tests; preserve required inherited checks.
Record actual results and unsupported targets separately. Use one Draft PR
for this related delivery; no merge, publication or production deployment
without its own authorization and gates.

## Development process execution

For new or materially changed maintained JS/TS finite external commands, use
[`node-or-bun`](https://github.com/agent-teams-ai/node-or-bun) directly or an
existing qualified runner that delegates to it. Select the Node adapter at the
existing tooling entrypoint; no runtime autodetection or second generic runner.
Read the [process contract](https://github.com/agent-teams-ai/node-or-bun/blob/main/docs/process-contract.md)
and [organization rule](https://github.com/agent-teams-ai/.github/blob/main/docs/development-tools.md#node-or-bun-process-execution)
before changing the boundary. Develop reusable gaps at that owner. Record a
concrete unsupported requirement, lifecycle owner and qualification evidence for
any specialized exception in the existing plan or review. Keep development
process tooling outside the public SDK's runtime dependency closure. Do not
migrate unrelated code.
The [D10 plan](docs/plans/standalone-process-qualification-plan.md) records this
adoption's scope, specialized lifecycle owners and required evidence.

## SDK authoring and local authority

Follow the E — embedded profile and the local adoption record in
[SDK design](docs/integration/sdk-design.md#8-universal-sdk-embedded-profile-adoption).
Do not add generators or Foundation runtime imports when the embedded profile
does not need them. For standalone completion read the
[current D12 plan](docs/plans/standalone-developer-experience-plan.md), the
[D11 baseline](docs/plans/offline-sdk-boundary-completion-plan.md) and the
[D9 SDK boundary](docs/plans/standalone-sdk-completion-plan.md). Do not infer product
adoption or add unsupported profiles from a release candidate.

For the first standalone frontend/backend run, follow the canonical
[offline client quickstart](docs/integration/offline-client-quickstart.md).
Its exported README is derived from that guide, not a second maintained copy.
For a new feature, use the [consumer checklist](docs/integration/consumer-readiness.md)
and [owner/client contracts](docs/integration/offline-client-contracts.md).
Keep the example's domain/Host source separate from public SDK exports. Update
the existing source closure and document-origin journey together; never create
another starter implementation or satisfy a consumer import from fixture internals.

For all SDK work, follow the required organization
[Universal SDK engineering standard](https://github.com/agent-teams-ai/.github/blob/02f7c7d8b32dd0b1c6d816cc207a2f791bb270f2/docs/universal-sdk-standard.md),
Foundation's [authoring guide](https://github.com/agent-teams-ai/engineering-foundation/blob/main/docs/reference/universal-sdk.md),
and this repository's [Library adoption record](docs/integration/universal-sdk.md).
Use `pnpm sdk:check` for the complete native gate and `pnpm sdk:pack` for the
qualified implementation and internal contract artifacts. Keep Foundation
development-only. The internal `@agent-teams/sync-contracts` package is separately
packable for contract-only qualification. The published 0.3.0 SDK exposes
its declarations from `@agent-teams/sync-foundation/contracts`; the historical
0.1.0 archive predates that subpath. See the
[exact release record](docs/integration/qualification.md#released-030-and-exact-main-qualification-2026-12-13). The SDK archive must not depend on
the private workspace package at runtime. New languages require actual installed
implementation calls, not compilation alone. No generation command for authored APIs.

Read [ADR-0003](docs/decisions/0003-local-authority-and-sdk-engineering.md) before
changing Fully Local topology and [D8](docs/plans/offline-sdk-dx-plan.md) for the
accepted reference profiles retained by D12. Preserve one PostgreSQL command/receipt owner. Distinguish WAN
independence, cached availability and independent client custody; do not infer
one from another. Do not invent no-op methods to make direct mode resemble an
unsupported durable authoring profile. Keep decision history and exact E2E evidence.
