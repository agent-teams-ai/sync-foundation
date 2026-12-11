# SDK design — easy consumption and cross-language readiness

Status: historical owner-requested research and design, 2026-11-27, followed
by the materialized [embedded-profile record](#8-universal-sdk-embedded-profile-adoption).
The [D11 plan](../plans/offline-sdk-boundary-completion-plan.md) owns current
corrections over the qualified D10 baseline. Illustrative APIs below are not exports.
This is a companion to the [initial plan](../plans/initial-implementation-plan.md)
and [first relational profile](../architecture/first-relational-profile.md).
No new SDK generator, wire contract, package name, language runtime or
central tooling policy is admitted by this document.

## 1. Three different things commonly called SDK

| Surface | Purpose | Owner and default |
| --- | --- | --- |
| Embedded library SDK | Execute useful functionality directly inside a process, including offline | Library's curated public types, functions, factories, adapters and examples; TS first |
| Service SDK | Call an independently running service via its supported protocol | Product/service owns IDL, wire compatibility, authentication, semantic facade; generate language-native transport from owner contract |
| Native component bindings | Execute a shared portable implementation in another language/runtime, including offline | Implementation owner; select native ABI or Wasm profile only for a real requirement |

A generated network client is not an offline engine. A TypeScript declaration
file is not an implementation in Go/Python/Swift. An IDL defines boundary
semantics, not resource ownership, queue durability, CRDT execution or
business logic. Native offline support requires the actual local engine,
storage and resource integration in the target environment.

Sync Foundation starts as an embeddable TypeScript library with an optional
PowerSync adapter; it is not a universal network service or a new wire
protocol. Other-language products can use their existing API and official
engine SDK, with the same owner contract and shared behavioral laws. Qualify
each claimed native profile. A separate service/client SDK is appropriate
only when a concrete independently hosted API actually needs one.

## 2. Existing organization choices — reuse, don't restart

- [Orchestrator ADR-0015](https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/main/docs/decisions/0015-handwritten-capability-sdk-over-internal-transports.md),
  [ADR-0016](https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/main/docs/decisions/0016-protobuf-buf-connect-control-api.md)
  and [SDK and Transports](https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/main/docs/architecture/sdk-and-transports.md)
  already select feature-owned Protobuf, Buf lint/generation/compatibility,
  Connect transport and a curated idiomatic facade above generated types.
  Public API, integration events, SDK version and domain types are distinct.
- [Identity](https://github.com/agent-teams-ai/identity/blob/main/docs/plans/identity-service-implementation-plan.md)
  uses versioned public contracts and thin TS/Go clients. Its actual
  implementation [PR #2](https://github.com/agent-teams-ai/identity/pull/2)
  and the accepted Orchestrator SDK plan are the first candidates for
  comparing shared generation and verification workflows.
- [Payments SDK](https://github.com/agent-teams-ai/payments-sdk) is an
  embedded library with separate provider, storage and optional GM
  integrations. It does not need to be forced into a generated RPC model.
- [Agent Runtime](https://github.com/agent-teams-ai/agent-runtime) owns
  its published language, execution and receipts. Do not substitute a shared
  wire envelope or make it consume another product's SDK model.
- [Engineering Foundation](https://github.com/agent-teams-ai/engineering-foundation)
  already owns development-time package scaffolding, source policy,
  public API/release and conformance mechanisms; Stack owns tooling.
  Extend an existing applicable mechanism instead of a parallel
  framework. The existing `package.public-api-compatibility` capability
  owns released TypeScript API evidence; do not implement another API-diff tool. FMS/CMS and LMU apply to actual composition/lifecycle scope,
  not to generated client DTOs or every pure helper.

## 3. Open-source tool comparison

Source read 2026-11-27. These are design-fit scores (1–10), not measured
performance or qualification. Verify exact versions, licenses, dependency
closure, generated output and target-language maturity at adoption.

| Solution | Useful capability | Fit / selection |
| --- | --- | --- |
| [Buf](https://github.com/bufbuild/buf) + [ConnectRPC](https://connectrpc.com/docs/introduction/) | One Protobuf schema, generated clients, local lint/breaking/drift checks, unary and streaming RPC | 10 for existing Connect services; reuse current decision; not required for embedded library |
| [OpenAPI Generator](https://github.com/OpenAPITools/openapi-generator) | Broad REST/OpenAPI SDK language coverage and generated models/clients | 9 for existing REST APIs; qualify each generator and curate output |
| [Kiota](https://learn.microsoft.com/en-us/openapi/kiota/overview) | Typed REST clients with shared request/serialization adapters, multiple languages | 8 for REST APIs; compare generated ergonomics and runtime dependencies |
| [TypeSpec](https://typespec.io/docs/emitters/clients/introduction/) | Contract authoring and HTTP SDK/OpenAPI emitters; some client emitters preview | 7 for new REST-first systems; no second IDL for accepted Protobuf service |
| [Smithy](https://smithy.io/2.0/index.html) | Protocol-agnostic IDL and generator ecosystem, service modeling and client behaviors | 7 for a new protocol-heavy SDK; not justify migrating present contracts |
| [UniFFI](https://mozilla.github.io/uniffi-rs/latest/) | Native language bindings from a Rust library for Swift/Kotlin/Python and other supported targets | 8 for actual Rust-native shared implementation; not a TS-to-native transpiler |
| [Wasm Component Model / WIT](https://component-model.bytecodealliance.org/design/wit.html), [wit-bindgen](https://github.com/bytecodealliance/wit-bindgen) | Language-neutral component interfaces and binding generation | 8 for separately qualified portable pure computation/extension profile; IO, native SQLite, threads and custody need actual Host support |

Buf supports [local plugins](https://buf.build/docs/generate/overview/)
and [breaking checks against local/Git baselines](https://buf.build/docs/breaking/usage/);
a mandatory commercial registry or cloud code generation is unnecessary.
Connect has Go/TS/Swift/Dart implementations and other language targets
including Kotlin/Python/Rust at different maturity levels; check the
[official support guide](https://connectrpc.com/docs/introduction/) before
advertising support. Use compatible gRPC only if the owner endpoint and
profile actually support it. Browser streaming limits and native mobile
storage are separate qualifications.

For cross-language ergonomics, follow established
[Azure SDK design](https://azure.github.io/azure-sdk/general_design.html)
and [documentation](https://azure.github.io/azure-sdk/general_documentation.html)
principles where consistent with existing product contracts: idiomatic
language API, one clear entrypoint, minimal setup, typed errors, native
cancellation, stable pagination and examples exercised by CI. Do not copy
Azure-specific naming, versioning or retry policy blindly.

## 4. Sync Foundation SDK: practical public surface

First delivery is a small local embedded SDK, not a new separate
generated product SDK. The following shape is illustrative for developer
ergonomics, not names, code, types or registry packages already available.

```ts
// Application-owned config and credentials, selected engine injected at edge.
// Names are illustrative; exact API is derived from P1 and P2.
const sync = createPowerSyncClient({
  target,
  database: hostOwnedDatabase, // explicitly borrowed in this example
  credentials: scopedCredentialProvider,
  submit: ownerCommandClient.submit,
});
try {
  await sync.start();
  const admission = await sync.enqueue(intent);
  // admission means local durable commit, not remote acceptance.
  // Owner feature supplies the query/read-model mapping.
  const subscription = sync.watchStatus(onStatus);
  try {
    // Observe local pending, owner receipt, and replicated revision.
  } finally {
    await subscription.close();
  }
} finally {
  await sync.close(); // releases own subscription/connection, not borrowed DB
}
```

Avoid giving a constructor a bag of all possible engines/services or raw
SQL credentials. The concrete adapter may own both its database and native
connector; do not require another abstract storage argument if it would
duplicate the upstream resource. A borrowed DB, credential provider,
connection or queue is not closed by a consumer that did not acquire it.
Keep connection/credential/scope explicit at composition; no hidden global
singleton or automatic fallback. Use upstream query API in the adapter
rather than create a lowest-common-denominator SQL DSL.

### Small entry surfaces, independently usable

| Logical public entry | Purpose | First-slice status |
| --- | --- | --- |
| Portable contracts/root | Outcome/state shapes, ordinary typed factory only if genuinely shared | P1/P2 |
| Client / server | Narrow headless facade or actual adapter helpers; no product model | P1/P2 as proven |
| PowerSync Web / Node | Selected SDK-specific integration, explicit storage and connection ownership | Selected Node/Chromium profile; separate dependencies if needed |
| Get Modular | Feature group and typed factory/entry authoring | Optional public adapter after real packed conformance |
| LMU | Compatible finite update integration at actual Host seam | Separately qualified P2, no assumed published package |
| Testing | Runner-neutral shared laws used by independent Hosts | Development-only entry when real callers exist |
| Document / attachments / native | Real future optional capabilities and upstream engine integration | Design only, no empty package or public stub |

Start from one feature/module and actual package boundaries; no mandatory
package per entry. Keep platform-specific imports out of ordinary root and
browser declaration closure. Public TypeScript types must compile using the
consumer's supported native toolchain; no private deep import, source alias
or mandatory React/Electron/GM/LMU dependency for ordinary use.
Package publication and SDK naming are decided when the packed closure exists.

### Developer onboarding is a deliverable, not a large framework

Provide one short Quickstart per actually qualified profile: install exact
archive/registry pin; choose direct or sync profile; supply owner projection,
credential callback and command handler; connect; submit offline change;
read local/remote status; close and reopen. Show how to integrate in the
existing frontend feature and backend owner, including independent local
operation. Expose actionable typed refusal/conflict and actual cleanup
results. Use the same runnable example as an E2E driver; no duplicate
documentation-only tests.

Record observed setup time, authored integration LOC, what remains
product-specific, which generated artifacts are excluded, and any repeated
glue in both hosts. Aim for a short useful example, not a numeric LOC
target or eliminating explicit security configuration. Only simplify
mechanisms actually repeated. A future external headless sync plugin
requires the separate EF/LMU complete lifecycle and authoring profile;
a plain SDK adapter is not an installed plugin.
The [qualification record](qualification.md#d11-callback-opening-and-setup-boundaries)
defines automated isolated-consumer timing and its cache/toolchain conditions.
It is evidence of those commands, not a measurement of human onboarding.

## 5. Cross-language path without reimplementing the engine

1. P1/P2: TypeScript embedded public SDK with Node and real Chromium;
   product-owned command/receipt contracts and typed local/remote ports.
   Use a versioned fixture protocol as needed; do not create a public
   Sync Foundation service IDL when no such service exists.
2. When an actual Go/Python/native product needs a remote owner API, generate
   its transport from that owner's existing Protobuf/OpenAPI. Supply an
   idiomatic facade only for meaningful owner semantics. A new service
   contract defaults to the existing Buf/Connect profile where appropriate;
   REST products retain one canonical REST schema. No schema duplication.
3. For native offline data: adopt upstream [PowerSync SDKs](https://github.com/powersync-ja)
   for the actual platform, not generated TS bindings or a cloud RPC proxy.
   Keep the semantic command/status laws and versioned product API aligned;
   run actual offline persistence/restart/permissions/queue tests for each
   language/platform claim. Go or Rust backend consumers can use the
   owning service's public API and qualified engine/source integration.
4. If a real common pure algorithm needs to run in several languages,
   compare native implementation + UniFFI and WIT/Wasm via the owning
   EF/native runtime profile. Only qualify a bounded concrete behavior;
   do not rewrite the TS library in Rust or create an FFI service bag now.

Suggested future sequence: TS first, Go remote client when a concrete
consumer (Identity/GetTok pattern) needs it, then Python or native mobile
only by actual demand. Swift/Kotlin/Dart offline SDK integration and a
remote client for those languages are different deliverables. No requirement
to generate every language on every change.

## 6. Ecosystem-wide SDK engineering — tool, not universal runtime

Owner direction: **standardize SDK engineering in Engineering Foundation**,
with independent embedded, service and native profiles.
[Engineering Foundation #491](https://github.com/agent-teams-ai/engineering-foundation/pull/491)
owns the common development-tooling implementation plan. Use its existing
library recipe, Public API, Buf qualification, quality gate runner and release
mechanisms; Stack owns applicable tool pins. The Sync Foundation library
owns its public API, implementation, adapters, consumer semantics and release.

The two workstreams proceed in parallel. E1 (embedded SDK) uses existing
Foundation tooling; it is part of the first useful Sync Foundation artifact.
S1 (real Buf TS/Go generation/drift observation) and N1 (one native UniFFI
binding fixture) belong to Foundation #491, not this library's P1/P2.
Do not wait for a new generator or new Foundation release to implement
ordinary typed library contracts with an already admitted toolchain.
No separate SDK repository, runtime Foundation dependency, universal IDL,
generic generator, or duplicated plan.

Use the existing consumer scripts and gates; the proposed
`sdk:generate` convention only applies to actual generated surfaces.
`sdk:check` may compose existing compile/API/pack/native checks.
Names are conventions, not a new universal CLI or a claim of implemented
tooling. Sync Foundation's first embedded SDK need not generate a wire API.
Any later service or native profile needs an actual owner contract and
separate target qualification.

A service SDK should keep generated types/transport behind feature-owned
mappers and language-idiomatic facade. Preserve existing owner command
identity and unknown result recovery. For Orchestrator use its current
[ADR-0071](https://github.com/agent-teams-ai/agent-teams-orchestrator/blob/main/docs/decisions/0071-separate-request-id-and-routed-operation-identity.md):
request ID and opaque server-owned Operation handle are distinct. Use the
owner's existing resolution API and retention, never derive an Operation ID
from a request. Retry only safe reads or explicitly
admitted idempotent commands, reuse IDs and budget, respect retry guidance.
A client wait timeout/cancel is not remote cancellation. Version API/schema,
SDK package, storage format, replica epoch and module generation separately.
For each supported wire target check absent vs explicit default, unknown enum,
64-bit integer/decimal precision, byte/time encoding and stable error metadata
using existing owner vectors. Do not convert protocol-specific numeric or
unknown values through a lossy common JSON model. Source/wire compatibility
and SDK facade compatibility are different gates; preserve current owner
baseline, deprecation and migration rules.
No secrets in config logs; credential retrieval at appropriate scope,
typed current receiver authority, no endpoint downgrade or token reuse.
Pagination/streams expose native cancellation, close and supported resume
semantics; do not pretend a returned iterator has finished consuming.

Verification: select one real command + query in two actual language
consumers where available, loss after commit and same-ID replay, incompatible
version/refusal, correct typed error and generated schema drift; native
pack/install and usable example. Reuse existing owner contract-vector
and release gates; no generator-per-language test matrix beyond advertised
targets. Protobuf source/wire compatibility is not semantic authorization
or offline durability proof.

The common-tool scope, qualification and estimates now belong to Foundation
#491. Do not maintain a second implementation estimate here.

## 7. Exit condition

P1/P2 includes the usable embedded TS SDK, real owner-feature integration,
packed closure, runnable onboarding and important semantic E2E in the
existing implementation estimate. Document future cross-language seams;
do not promise implemented SDKs for other languages or publish new APIs.
Record the first public npm release in [#2](https://github.com/agent-teams-ai/sync-foundation/issues/2).
Foundation #491 is the separate authorized common-tool proposal. Any
Sync-specific native/service SDK still requires owner qualification; do not
block first embedded delivery on it.

## 8. Universal SDK embedded profile adoption

Sync Foundation adopts the **E — embedded library** profile from the
[organization Universal SDK engineering standard](https://github.com/agent-teams-ai/.github/blob/main/docs/universal-sdk-standard.md).
This section is the local owner adoption record; the standard does not turn
Engineering Foundation into a production dependency or make Sync a service SDK.

- **Public owner:** Sync Foundation owns portable upload ports, ordered
  submit/receipt-persistence/completion, structural transaction refusals and
  optional PowerSync/Get Modular adapters. Feature owners define command
  identity, durable admission, business outcomes and recovery; Hosts own scope,
  access, acquired storage and lifecycle. Reference clients are not SDK exports.
- **Applicable shared mechanisms:** the existing exact development graph
  remains Foundation `4.0.3`, FMS `0.4.4`, Stack `0.4.0`. Foundation is
  development-only and supplies the existing package/scaffolding, source,
  quality and release mechanisms. This tuple is already recognized by central
  repository admission.
- **Generation decision:** no Buf/Protobuf or generated language SDK is needed
  for this embedded TypeScript library. There is no independent network service
  contract and no portable native core to bind through UniFFI. The native
  PowerSync engine and its official platform SDK remain adapter dependencies.
  Adding a generated-output comparator or a new generator here would be
  unnecessary.
- **Developer journey:** `pnpm build` and `pnpm check:static` qualify the
  source/tooling boundary; `pnpm test:packed` installs the actual packed
  archive into independent Hosts; `pnpm test:packed:services` adds real
  PostgreSQL/PowerSync and Chromium. The full `pnpm check` route includes the
  real-process/Git regressions, native offline, crash/reopen, authorization,
  conflict and bounded LMU
  journeys described in the [qualification guide](qualification.md).
- **Public package boundary:** the qualified source successor exposes the
  `@agent-teams/sync-foundation` root, type-only `./contracts`, `./powersync` and
  `./get-modular` entries. Its archive embeds contract declarations and has no
  runtime dependency on the private workspace package. Development tools,
  tests, Foundation, Stack and organization policy stay outside runtime closure.
- **Release boundary:** `@agent-teams/sync-foundation@0.1.0` was published on
  2026-12-02 with verified provenance. That registry version predates the
  `./contracts` subpath and direct-reader changes qualified by this source
  successor. D9 qualified a 0.2.0 candidate with independent npm installation;
  D10 added shared process tooling and D11 owns the current boundary corrections.
  Registry publication remains an explicit version-matched release action.
  No product adoption is claimed.

Existing commands are the explicit profile map: `test:packed` is the
installed-artifact check, `test:packed:services` is the real-service packed
qualification, and `check` is the full selected SDK check. No redundant
`sdk:generate` or wrapper command is added. A future service or native profile
requires a real owner contract/core and separate target-specific evidence.
