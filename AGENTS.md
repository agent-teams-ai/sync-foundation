# Repository instructions

Start with [initial implementation plan](docs/plans/initial-implementation-plan.md)
and [BOOTSTRAP](BOOTSTRAP.md). Follow the owner-assigned scope.
Before planning, implementing or reviewing read the organization
[Engineering Quality Standard](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md),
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
Prefer a few real E2E journeys over decorative unit tests; preserve required inherited checks.
Record actual results and unsupported targets separately. Use one Draft PR
for this related delivery; no merge, publication or production deployment
without its own authorization and gates.

## SDK authoring and local authority

For all SDK work, follow the required organization
[Universal SDK engineering standard](https://github.com/agent-teams-ai/.github/blob/02f7c7d8b32dd0b1c6d816cc207a2f791bb270f2/docs/universal-sdk-standard.md),
Foundation's [authoring guide](https://github.com/agent-teams-ai/engineering-foundation/blob/main/docs/reference/universal-sdk.md),
and this repository's [Library adoption record](docs/integration/universal-sdk.md).
Use `pnpm sdk:check` for the complete native gate and `pnpm sdk:pack` for the two
private artifacts. Keep Foundation development-only. Contracts are independently
installable in `@agent-teams/sync-contracts`; implementation and optional adapter
entries keep their own runtime dependencies. New languages require actual installed
implementation calls, not compilation alone. No generation command for authored APIs.

Read [ADR-0003](docs/decisions/0003-local-authority-and-sdk-engineering.md) before
changing Fully Local topology and [D8](docs/plans/offline-sdk-dx-plan.md) for the
current scope. Preserve one PostgreSQL command/receipt owner. Distinguish WAN
independence, cached availability and independent client custody; do not infer
one from another. Do not invent no-op methods to make direct mode resemble an
unsupported durable authoring profile. Keep decision history and exact E2E evidence.
