# Universal SDK adoption: Sync Foundation

Sync uses the **E — embedded library** profile of the organization
[Universal SDK engineering standard](https://github.com/agent-teams-ai/.github/blob/02f7c7d8b32dd0b1c6d816cc207a2f791bb270f2/docs/universal-sdk-standard.md).
Start with Foundation's
[authoring guide](https://github.com/agent-teams-ai/engineering-foundation/blob/main/docs/reference/universal-sdk.md)
when building another SDK. Foundation is development tooling; the installed Sync
packages do not depend on it at runtime. This record covers this repository, not
an assertion that every SDK in the organization has already migrated.

## Accepted toolchain and standard status

The D19 authored embedded candidate uses Foundation **4.3.3**,
Feature Module Standard **0.4.16**, Stack **0.6.0**, Node **26.12.1** and pnpm
**11.28.10**. The earlier published qualification retains its own exact toolchain evidence. All package pins remain exact and registry-resolved. The generation
observer added in Foundation 4.2.1 is unnecessary for this authored library.
The optional graph upgrade in central PR #507 is closed without merge and is
not needed here. Foundation #511 is merged; the maintained [organization
standard](https://github.com/agent-teams-ai/.github/blob/main/docs/universal-sdk-standard.md)
recognizes this E profile. Central #503 is historical and closed without merge.
This local adoption does not claim organization-wide deployment. See the
[D9 plan](../plans/standalone-sdk-completion-plan.md) for the accepted distribution
baseline, [D10](../plans/standalone-process-qualification-plan.md) for tooling
adoption, and [D12](../plans/standalone-developer-experience-plan.md) for the current
standalone developer journey. Start an application with the canonical
[first-app walkthrough](offline-client-quickstart.md); this page owns SDK authoring
and package qualification rather than a second application launch procedure.
The development-only `node-or-bun@0.3.0` executor and explicit Node adapter own
finite tooling commands; this adds no public SDK runtime dependency.

## One authoring route

```sh
pnpm install --frozen-lockfile
pnpm sdk:check
pnpm sdk:pack
```

`sdk:check` delegates to the existing complete `check` gate: strict compilation,
source/FMS/CMS/dependency/quality checks, real-process and binary Git regressions
through `test:process`, source semantics, packed external Hosts, actual
PostgreSQL/PowerSync and Chromium behavior, and Changesets release qualification.
Follow [qualification](qualification.md) to start those services
and browsers. A machine without them cannot claim the complete gate passed.
For a focused edit, `pnpm check:static` and `pnpm test` remain useful. They do not
replace the complete gate. CI calls the same repository entry.
The [D12 first-app route](offline-client-quickstart.md) adds an ordinary standalone
frontend/backend consumer; its commands belong to that guide and its exact
execution belongs to qualification. It does not replace the stronger SDK journeys.

`sdk:pack` builds the public SDK archive and the separate private contract qualification archive into `.qualification/packages`.
There is no generation command: these are authored TypeScript APIs, compiled with
the admitted Stack compiler. There is no new SDK framework, custom task runner or
runtime dependency on Engineering Foundation.

## Choose the smallest installed surface

| Need | Public package / entry | Ownership |
| --- | --- | --- |
| Use neutral command-upload types | `@agent-teams/sync-foundation/contracts` | Public type-only entry; no runtime implementation or optional peers |
| Settle an owner-defined command and durable receipt | `@agent-teams/sync-foundation` | Submit, persist receipt, then acknowledge |
| Adapt an actual PowerSync CRUD transaction | `@agent-teams/sync-foundation/powersync` | Optional upstream engine adapter |
| Compose that adapter with Get Modular | `@agent-teams/sync-foundation/get-modular` | Optional composition only |

The D18 source candidate additionally exposes an inert GM descriptor entry
`@agent-teams/sync-foundation/get-modular/contracts` and optional finite
`@agent-teams/sync-foundation/live` preparation. These are not present in the
published 0.3.0 package. See [ADR-0004](../decisions/0004-independent-sync-contracts-and-live-composition.md).

The source SDK embeds the compiled contract closure in its
SDK archive. The staged public runtime dependency closure does not include the
private workspace package. The workspace manifest correctly records the
runtime source import; the packer removes that coordinate only from the staged
self-contained SDK. The source workspace separately keeps
`@agent-teams/sync-contracts` as an independently packable artifact for
contract-only qualification. That artifact remains private and is not a public
npm coordinate.

The published `@agent-teams/sync-foundation@0.3.0` includes these entries and
routed feature-owner uploads. Install the exact version in an ordinary consumer
with `npm install --save-exact @agent-teams/sync-foundation@0.3.0` and select
optional peer engines only for the required profile. The
[release record](qualification.md#released-030-and-exact-main-qualification-2026-12-13)
identifies the verified archive and supported runtime boundaries. The 0.1.0
archive predates `./contracts`; 0.2.0 and 0.3.0 have both been published.
Source candidates and future releases still require exact-artifact qualification
and explicit version-matched release authorization.

## Install the qualified SDK archive in a fresh project

A successful qualification artifact contains `sync-foundation.tgz` and the
separate internal `sync-contracts.tgz`. The implementation archive is
self-contained for consumers: install only the SDK archive. Its type-only
`./contracts` entry is embedded in the SDK declarations; no private package
override or second runtime dependency is required.

Save this `package.json`:

<!-- sdk-example:implementation-manifest -->

```json
{
  "name": "sync-sdk-consumer",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@11.28.10",
  "dependencies": {
    "@agent-teams/sync-foundation": "file:./artifacts/sync-foundation.tgz"
  }
}
```

<!-- /sdk-example:implementation-manifest -->

Run `pnpm install --offline --ignore-scripts --no-frozen-lockfile` once to
create the native lock, then use `pnpm install --offline --frozen-lockfile`
for repeats. This portable profile requires no optional adapters. Select and
pin the actual upstream PowerSync/Get Modular packages only when using those
public entries. The packed qualification extracts this literal manifest,
installs only the SDK archive. Independent npm and pnpm consumers qualify
portable execution, strict root/contracts compilation and the SDK-only
runtime dependency closure.

## An independently installed contract consumer

This is an internal qualification route. Public application authors use the SDK's
`./contracts` entry and do not install this private package.

This complete example is extracted from this document, strictly compiled and run
in a fresh installation containing only the private contract qualification archive. It demonstrates
that an owner and pending work can be defined without the implementation, a
service, an engine or Foundation. It is a contract example, not durable storage or a public npm installation path.

<!-- sdk-example:contracts-consumer -->

```ts
import type { CommandUpload, PendingUpload } from "@agent-teams/sync-contracts";

type Rename = { readonly requestId: string; readonly title: string };
type Receipt = { readonly requestId: string; readonly outcome: "committed" };
const events: string[] = [];
const owner: CommandUpload<Rename, Receipt> = {
  async submit(command) {
    events.push("submit");
    return { requestId: command.requestId, outcome: "committed" };
  },
  async persistReceipt(command, receipt) {
    if (command.requestId !== receipt.requestId) { throw new Error("Wrong request"); }
    events.push("persist");
  },
};
const pending: PendingUpload<Rename> = {
  command: { requestId: "original-request", title: "My note" },
  async complete() { events.push("acknowledge"); },
};
const receipt = await owner.submit(pending.command);
await owner.persistReceipt(pending.command, receipt);
await pending.complete();
if (events.join(",") !== "submit,persist,acknowledge") { throw new Error("Wrong settlement order"); }
```

<!-- /sdk-example:contracts-consumer -->

Actual runtime behavior is qualified separately through the installed SDK and
file-backed SQLite, including rejection and unknown-result custody. The Notes
and Template Hosts consume public exports from the same packed implementation.
The private source paths and unselected optional entry dependencies are tested
as rejecting controls. Documentation is not a second implementation of the SDK.

## Supported languages and next language

This Sync implementation is TypeScript/JavaScript. The existing Node and Chromium
qualification does not imply Go, Python, Swift or mobile offline support.
For a new remote client, reuse the owning service's one IDL and selected generator;
for a native offline client, use the actual upstream native engine. Apply the
Service or Native profile in Foundation, retain the semantic vectors, install
the real language package and call its actual implementation before adding a
support claim. A generated transport does not implement offline persistence.

## Decisions and evidence

The [D8 plan](../plans/offline-sdk-dx-plan.md) records the concrete migration and
qualification scope. [ADR-0003](../decisions/0003-local-authority-and-sdk-engineering.md)
records the local-authority choice, alternatives, measured limits and reasons.
Keep completed run SHAs and artifact hashes with the owning PR and qualification
records. An archive, passing compilation or a merged PR alone is not end-to-end
behavioral evidence.
