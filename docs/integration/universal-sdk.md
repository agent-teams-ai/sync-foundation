# Universal SDK adoption: Sync Foundation

Sync uses the **Library** profile of the organization
[Universal SDK engineering standard](https://github.com/agent-teams-ai/.github/blob/02f7c7d8b32dd0b1c6d816cc207a2f791bb270f2/docs/universal-sdk-standard.md).
Start with Foundation's
[authoring guide](https://github.com/agent-teams-ai/engineering-foundation/blob/main/docs/reference/universal-sdk.md)
when building another SDK. Foundation is development tooling; the installed Sync
packages do not depend on it at runtime. This record covers this repository, not
an assertion that every SDK in the organization has already migrated.

## Accepted toolchain and standard status

The authored Library profile uses the existing admitted Foundation **4.0.3**,
Feature Module Standard **0.4.4**, Stack **0.4.0**, Node **26.11.1** and pnpm
**11.20.0**. All package pins remain exact and registry-resolved. The generation
observer added in Foundation 4.2.1 is unnecessary for this authored library.
Its optional graph upgrade is prepared in central PR #507, not silently adopted.

The owner has required this SDK workflow. The linked exact organization-standard
source is independently reviewed in central PR #503; its main-branch merge is
blocked by the pre-existing admission/protection-profile mismatch. This local
adoption and its checks are concrete; organization-wide deployment is not claimed.
See the [D8 plan](../plans/offline-sdk-dx-plan.md) for the exact external boundary.

## One authoring route

```sh
pnpm install --frozen-lockfile
pnpm sdk:check
pnpm sdk:pack
```

`sdk:check` delegates to the existing complete `check` gate: strict compilation,
source/FMS/CMS/dependency/quality checks, source semantics, packed external Hosts,
actual PostgreSQL/PowerSync and Chromium behavior, and private Changesets release
qualification. Follow [qualification](qualification.md) to start those services
and browsers. A machine without them cannot claim the complete gate passed.
For a focused edit, `pnpm check:static` and `pnpm test` remain useful. They do not
replace the complete gate. CI calls the same repository entry.

`sdk:pack` builds and packs both private archives into `.qualification/packages`.
There is no generation command: these are authored TypeScript APIs, compiled with
the admitted Stack compiler. There is no new SDK framework, custom task runner or
runtime dependency on Engineering Foundation.

## Choose the smallest installed surface

| Need | Public package / entry | Ownership |
| --- | --- | --- |
| Implement an owner or Host against neutral ports | `@agent-teams/sync-contracts` | Types only; no implementation or optional peers |
| Settle an owner-defined command and durable receipt | `@agent-teams/sync-foundation` | Submit, persist receipt, then acknowledge |
| Adapt an actual PowerSync CRUD transaction | `@agent-teams/sync-foundation/powersync` | Optional upstream engine adapter |
| Compose that adapter with Get Modular | `@agent-teams/sync-foundation/get-modular` | Optional composition only |

The implementation imports its contracts through the public contract package.
Existing type imports from the implementation root continue to work as re-exports;
new contract-only consumers should import the independent package. No command,
receipt, retry or storage semantics changed through this extraction.
The candidates remain private `0.0.0`; use the two exact built archives until the
separate [public release milestone](https://github.com/agent-teams-ai/sync-foundation/issues/2).
The packed test uses an explicit local archive substitution for the unpublished
contract dependency and verifies that every unrelated registry edge stays frozen.
It does not claim an npm registry release has occurred.

## Install the private implementation in a fresh project

Place the two archives from a successful qualification artifact at
`artifacts/sync-contracts.tgz` and `artifacts/sync-foundation.tgz`. For a local
build, copy the corresponding `agent-teams-sync-*-0.0.0.tgz` files produced by
`pnpm sdk:pack` to those paths. Verify the qualification's archive hashes before
using it. Keep both archives from the same qualified source revision.

Save this `package.json`:

<!-- sdk-example:implementation-manifest -->

```json
{
  "name": "sync-private-consumer",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@11.20.0",
  "dependencies": {
    "@agent-teams/sync-contracts": "file:./artifacts/sync-contracts.tgz",
    "@agent-teams/sync-foundation": "file:./artifacts/sync-foundation.tgz"
  }
}
```

<!-- /sdk-example:implementation-manifest -->

Save this `pnpm-workspace.yaml` beside it. The exact local override resolves the
implementation's unpublished contract dependency; it is required even when the
contract archive is also a direct dependency.

<!-- sdk-example:implementation-workspace -->

```yaml
overrides:
  "@agent-teams/sync-contracts": file:./artifacts/sync-contracts.tgz
```

<!-- /sdk-example:implementation-workspace -->

Run `pnpm install --offline --ignore-scripts --no-frozen-lockfile` once to create
the native lock, then use `pnpm install --offline --frozen-lockfile` for repeats.
This portable profile requires no optional adapters. Select and pin the actual
upstream PowerSync/Get Modular packages only when using those public entries.
The packed qualification extracts both files above verbatim, installs the two
archives and runs the file-backed portable consumer in that project.

## An independently installed contract consumer

This complete example is extracted from this document, strictly compiled and run
in a fresh installation containing only the contract archive. It demonstrates
that an owner and pending work can be defined without the implementation, a
service, an engine or Foundation. It is a contract example, not durable storage.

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
