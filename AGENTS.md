# Repository instructions

**Live-update-first:** before applicable module design, implementation or review, read the [organization rule and maintained executable examples](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md#live-update-first-start-here). Check the current example sources and qualification status before copying them; use LMU only for qualified target profiles and keep any temporary fallback explicit in the owning plan/ADR.

Start with [initial implementation plan](docs/plans/initial-implementation-plan.md)
and [BOOTSTRAP](BOOTSTRAP.md). Follow the owner-assigned scope.
Before planning, implementing or reviewing read the organization
For SDK work, follow the E — embedded profile and the local adoption record in
[SDK design](docs/integration/sdk-design.md#8-universal-sdk-embedded-profile-adoption).
Do not add generators or Foundation runtime imports when the embedded profile
does not need them.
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
Prefer a few real E2E journeys over decorative unit tests; preserve required inherited checks.
Record actual results and unsupported targets separately. Use one Draft PR
for this related delivery; no merge, publication or production deployment
without its own authorization and gates.
