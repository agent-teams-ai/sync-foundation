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

Planning checkpoint: verify Markdown and source links and read back exact
remote commit. Runtime/source checks do not exist yet; do not claim them.
For implementation, materialize real FMS/CMS/source/format/quality policy
and full native gate with first meaningful feature. Prefer a few real E2E
journeys over decorative unit tests; preserve required inherited checks.
Record actual results and unsupported targets separately. Use one Draft PR
for this related delivery; no merge, publication or production deployment
without its own authorization and gates.
