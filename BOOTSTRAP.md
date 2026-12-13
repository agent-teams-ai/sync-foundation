# Sync Foundation bootstrap

Status: implemented SDK with a verified published 0.3.0 release and separately
qualified reference Hosts; the bootstrap caller is pinned to an accepted immutable central
checker. The owner selected this repository as the
independent synchronization library. Intended classification: organization-owned
production library, Foundation consumer, not a governance/controller producer.
Native tools, the adopted FMS/CMS profile and executable quality gates are
materialized. Central registration, managed Docs admission, remote required-check
enforcement and package release are separate claims. The
[qualification guide](docs/integration/qualification.md) records the current
installed SDK and bounded LMU fixture route.
The [D12 plan](docs/plans/standalone-developer-experience-plan.md) owns current
standalone developer experience work. The [D10 plan](docs/plans/standalone-process-qualification-plan.md)
retains process-tool adoption and lifecycle exceptions. Application authors start
with the [canonical first-app walkthrough](docs/integration/offline-client-quickstart.md);
this bootstrap document is the SDK maintainer's architecture/admission route.

## 1. Read the shared owners

| Authority | Reviewed source / entrypoint |
| --- | --- |
| Organization policy, quality, adoption | [Central main 283c9b8](https://github.com/agent-teams-ai/.github/tree/283c9b8d79580b48be5b1b8d6a94a09b9543185b), [bootstrap](https://github.com/agent-teams-ai/.github/blob/main/docs/repository-admission.md#new-repository-bootstrap), [quality](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md) |
| Feature ownership | [Immutable FMS v1.1](https://github.com/agent-teams-ai/.github/blob/main/docs/architecture/feature-module-standard/v1.1.md) and its [adoption contract](https://github.com/agent-teams-ai/.github/blob/main/docs/architecture/feature-module-standard/README.md) |
| Composition and Resources | [GM CMS at e5bed69](https://github.com/agent-teams-ai/get-modular/blob/e5bed69b096949346b9c2ffeed24850f86abd406/docs/architecture/common-assembly.md#consumer-module-standard), [quickstart](https://github.com/agent-teams-ai/get-modular/blob/main/docs/guides/consumer-quickstart.md) |
| Engineering Foundation and Stack | [Foundation f6773b1](https://github.com/agent-teams-ai/engineering-foundation/tree/f6773b1b227036d0303cc6e809e85ce2ceaf98ab), [consumer route](https://github.com/agent-teams-ai/engineering-foundation/blob/main/docs/development/consumer-adoption.md), [tool catalog](https://github.com/agent-teams-ai/.github/blob/main/docs/development-tools.md) |
| Live updates | [LMU f38f2e6](https://github.com/agent-teams-ai/live-module-updates/tree/f38f2e634e7b9e28e4294f1ea8f7ead909e35ab9), [cooperative profile](https://github.com/agent-teams-ai/live-module-updates/blob/main/docs/decisions/0001-cooperative-update-profile.md) |
| Extension trust | [EF 90ae169](https://github.com/agent-teams-ai/extension-foundation/tree/90ae169e3ec4cdacac5042a6384a84fd12f3ac40) |
| Reference repositories | [Identity bootstrap](https://github.com/agent-teams-ai/identity/blob/main/BOOTSTRAP.md), [Identity implementation #2 at ff712bd](https://github.com/agent-teams-ai/identity/pull/2), [LMU production source adoption](https://github.com/agent-teams-ai/live-module-updates/blob/main/docs/decisions/0002-production-source-adoption.md) |

Read current upstream sources at the start of implementation; historical SHAs
record the planning observation, not an adopted dependency pin.
Use Identity's separation of design, admission, ownership, and actual native
checks. Do not copy its domain, Keycloak, protobuf, backend server, generated
sources, long test matrix, obsolete compiler coverage or exact package graph.
Use the LMU portable library + optional adapter pattern as a closer runtime
model. Both references have pending transitions of their own.

## 2. Version selection — one shared authority

Use the [backend reference](https://github.com/agent-teams-ai/.github/blob/main/docs/backend-stack.md)
and proposed [Technology Stack Catalog #474](https://github.com/agent-teams-ai/.github/pull/474);
its current proposal is [b1dbd41](https://github.com/agent-teams-ai/.github/blob/b1dbd410d25b96317a6adcece3b4b847b666dc50/docs/technology-stack.md).
The proposed shared version-selection catalog is not a merged runtime lockfile.
Check its actual status and newest eligible registry/release metadata at each
relevant dependency change. Record exact selected package family, channel,
artifact and integrity in the native lock and owner adoption record, not a
second manually maintained version list here. Update the owning shared catalog
when an actual common selection changes. Exclude private source details from
the public observation dashboard.

- Use a coherent Stack-owned compiler/linter/formatter profile, strict
  TypeScript 7.0.2 or newer; no standalone competing compiler/tool pins.
  Node 26 tooling and Node 24 compatibility follow the current organization
  profile and actual package support. Use one exact native manager and lock.
- The accepted successor delivered by Central
  [#447](https://github.com/agent-teams-ai/.github/pull/447) recognizes the
  selected Foundation/FMS/Stack graph. The adopted immutable revision is pinned
  in `.github/workflows/repository-admission.yml`; actual source-bound hosted
  results are recorded in [PR #1 checks](https://github.com/agent-teams-ai/sync-foundation/pull/1/checks).
  For later dependency changes, verify the accepted checker and eligible
  compatible graph; never weaken gates, invent compatibility fields or silently
  downgrade.
- Use the latest qualified compatible PostgreSQL/source driver and PowerSync
  Open Edition for the fixture, after exact compatibility/license verification.
  New TypeScript/PostgreSQL application persistence follows the current
  [MikroORM rule and scoped exceptions](https://github.com/agent-teams-ai/.github/blob/main/docs/backend-stack.md#orm-first-persistence-and-direct-driver-exceptions).
  Sync's portable library owns no application database. Its existing disposable
  SQL/driver fixtures retain their admitted SDK/storage qualification scope;
  this guidance does not assign a fixture migration or add an ORM to the SDK.
- Reuse GM's public compatible package family and actual CMS pin; LMU/EF
  private TEST artifact and stable production admission are separate.
  Inspect published competitive-plugin owner handoffs (Research #31) and
  the still-open [LMU #12](https://github.com/agent-teams-ai/live-module-updates/pull/12)
  current-tooling/module-reuse proposal before selecting exact supported
  Resources/Observation/Effect/LMU paths. Observation is a latest-state
  projection, not a durable command/event/receipt bus. Native Effect is
  opt-in when the selected concrete host owns that lifecycle; no extra adapter
  or deep imports without a real supported profile.
  No dependency on a floating branch, unpublished registry package name,
  moving container tag or guessed exported API.
- Do not install an entire backend catalog for a library. No mandatory
  service process or Identity, Dapr, NATS, React or Electron in the portable
  API. Install only concrete fixture and adapter dependencies.

## 3. Implementation admission checklist (P1)

Follow the accepted [repository admission](https://github.com/agent-teams-ai/.github/blob/main/docs/repository-admission.md#new-repository-bootstrap)
and consider the complete applicable foundation design in [#448](https://github.com/agent-teams-ai/.github/pull/448)
without treating that open proposal as accepted.

1. Select the first fixture and its actual source owners; pin exact immutable
   FMS v1.1 version/digest/source and CMS contract in local profile/adoption
   decisions. Full FMS applies to the library's real capabilities. No SDK
   exemption. Choose actual platform-library/adapter roles and contract,
   application, adapter, composition and testing roots; use only real roles.
2. Install exact compatible development-only Foundation/FMS/Stack and commit
   native lock. Use Foundation's eligible package/scaffold Plan/Apply/Receipt
   mechanisms rather than reproduce them. Create actual source dependency and
   package declaration policy, suppression governance, source and format
   coverage tied to real compiler/topology authority. Compile all maintained
   TypeScript including tooling, tests and fixture source in strict projects.
3. Author actual GM feature group, typed dependency records, entry/profile
   and Host composition in the selected CMS scope. Use public conformance
   mechanisms. Require negative missing/undeclared dependency and deep-import
   controls; use real acquired/borrowed resource lifetime and cleanup.
   Design static and LMU-qualified update composition in the same ownership
   model; no private runtime kernel or duplicate resolver.
4. Evaluate Foundation capabilities by applicability: workspace declarations,
   source coverage, format/typed/suppression, FMS/CMS conformance, contract
   vectors/executable specifications for real high-risk behavior, documentation
   links, public exports/security/release checks, agent workflow, and existing
   scaffolding. Install what applies against actual sources; no placeholders,
   duplicate test tools or generic extra checker. Managed Docs/cohort requires
   separate eligible admission, not a copied profile. Register through existing
   owner routes when eligible.
5. Provide native changed/fast/full routes with one complete `pnpm check`
   (or reviewed supported manager equivalent), actual strict compilation,
   relevant static and native behavioral gates, FMS and Foundation complete
   checks including assert-dev-only and assert-registry. All declared mandatory
   commands are reachable. Add only proportionate critical E2E, no tests for
   every generated file. Make hosted required CI run the complete appropriate
   route unconditionally with immutable action/caller pins.
6. For SDK/public surfaces reuse actual Foundation public API, release and
   pack/install checks; qualify optional adapter and peer closure. Read
   [SDK design](docs/integration/sdk-design.md) for existing owner IDL and
   local code generation route if a service contract is actually needed.
   No separate SDK tooling package or generated cross-language SDK in P1/P2.
7. Render central repository-admission and commit identity callers from
   the actual reviewed immutable defining source, using its existing render
   route. Verify caller contents, installed source, exact native check and
   separate hosted required-check enforcement. No bypass, conditional green
   check or assumption that organization defaults install workflows. Follow
   [authorship policy](https://github.com/agent-teams-ai/.github/blob/main/GOVERNANCE.md#commit-and-pull-request-authorship).
8. Execute real source checks, frozen install and build; independent fixture
   E2E, packed artifact install/export closure and narrow negative controls.
   Record exact head, selected versions/digests, actual tests and supported
   targets. Configured_not_qualified is not admitted; separate source review,
   central registry and managed Docs, runtime and release evidence.

The implementation uses the declared Node/pnpm pins and native lock. `pnpm
check:static` owns source/FMS/CMS and strict compilation; `pnpm check` also runs
the installed artifact through native, PostgreSQL/PowerSync and Chromium
journeys. Services and exact Chromium are provisioned by the qualification
workflow. A machine without them can run the independent local routes but must
not report the full gate as passed. Caller updates must select an accepted
immutable central revision and follow the reviewed consumer adoption route.
Assess the actual hosted result for each source head; never substitute an open
PR pin or downgrade the selected development graph.
