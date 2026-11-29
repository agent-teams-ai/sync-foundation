# Sync Foundation issue #2 — concrete release preflight

Prepared 2026-11-29. This is a retained release proposal and baseline evidence. It does not
change the SDK manifest, registry, publication guard or license. The proposed
manifest retains `private: true`.

## Current private qualification candidate

The accepted [private release qualification plan](../../plans/private-release-qualification-plan.md)
now has a reconstructed development-only implementation in
`tools/check-release.ts` and `tools/release-observation.ts`. It runs official
Changesets 3.1.0 status/version in disposable Git with the actual three manifests,
then checks independent observations through public Release Checks 0.1.0.
The real SDK manifest and all publication decisions remain unchanged.

The official engine executed locally and then in clean exact-source
[run 46266366712](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46266366712)
at `4b5a9840808a287b22cd060a1e3ac9d7c9974afe`. SDK 0.1.0 and dependent fixture
0.0.1 passed the public candidate relation; a fresh SDK export change was
rejected against the same frozen inputs. Source bytes and modes stayed unchanged.
The hosted receipt explicitly binds that clean source; local dirty evidence is
retained separately.

The existing qualification workflow now includes separate read-only SDK and
source/build SPDX steps, pinned to SBOM Action v0.24.4 and Syft v1.57.2. New
source review and full runtime CI passed on the source above. Inspecting its
first SDK SPDX exposed a directory-only inventory, so the workflow now requires
the actual npm component from the exact archive. The
[PR #6 delivery record](https://github.com/agent-teams-ai/sync-foundation/pull/6)
must retain corrected-head and resulting-main receipts after each is verified;
earlier receipts below remain historical.

## Outcome

The verified private SDK is small enough for a bounded first `0.1.0` release.
Its complete archive contains 28 files and 15,266 unpacked bytes: 13 JavaScript
files, 13 declarations, `package.json` and README. There are no direct runtime
dependencies, bundled third-party packages, native binaries, source maps,
fixtures or credentials in this archive. The independently installed entry
profiles have closures of zero, one and three external packages respectively.

The actionable draft identity is **`sync-foundation@0.1.0`**. This is a proposed
public coordinate, not an existing publication or a reserved namespace. The
version describes the first supported narrow SDK surface; it does not promise a
complete product offline platform. The current private `@agent-teams/...@0.0.0`
artifact remains unchanged.

Three genuine owner inputs remain: the project's license and copyright text,
the accepted public identity, and the approved public source exposure. Final
publication additionally requires the existing explicit approval of a concrete,
qualified archive. These are distinct from implementation work and provider
readiness; no absent npm token or permission failure is asserted.

## Verified evidence baseline

All executed evidence here belongs to source
`2c20ef502bd2fd8685700581b9e854171b80718d`, not to an upcoming review-fix head or
to the proposed `0.1.0` metadata.

| Evidence | Exact identity |
| --- | --- |
| Hosted qualification | [Run 46251959296](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46251959296), job `141311962866` |
| Retained artifact | [15305894926](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46251959296/artifacts/15305894926) |
| Artifact ZIP SHA-256 | `7640ab86376382020541d9856308a98c8871075952a5d045e6df4abff5b40df3` |
| SDK archive SHA-256 | `b731b9a90c149e2e049c79eeaf32411971aa0e4be7c47b12c99f900efc2c2e4c` |
| SDK archive bytes | `4510` |
| Source lock SHA-256 | `b202edc74b6d69bf2170eaf5f454137613ef05bdc8724e23ccf4347490e9507a` |
| Installed lock SHA-256 | `8715315850587abd2f753ca7f4d79b2e367f97d8e84914b69b615e45c129da48` |
| Runtime/tool manager | Node `26.11.1`, pnpm `11.20.0` |

The successful baseline run contains source 22/22, installed 22/22, actual
PostgreSQL/PowerSync 1/1 and Chromium 1/1. The browser journey terminates and
restarts the entire process three times. Both built shell versions have 28 files
and 27 precached entries, including the actual worker and WASM. Archive bytes
and every shipped dist-file hash were independently checked against
`installed-hosts.json`; the input browser evidence was read as well.

`qualification-update.json` additionally records the independently verified
review-fix and resulting-main runs, including failed-close recovery. Their SDK
archive bytes are unchanged. The proposed release metadata must acquire its own
exact archive receipt; historical green evidence cannot be relabeled.

Update: reviewed source `5f600c81f8f34f8ac8b68017e5d0455d52c210ad` subsequently
passed its full qualification and produced the identical SDK archive digest.
PR #5 merged normally at `1c26fae5b8bd5872e60faf433131d0a479a1068e`. The exact
resulting-main qualification [run 46254120033](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46254120033)
completed successfully; its downloaded source-bound artifact was independently
verified. Exact run/artifact bindings are recorded in `qualification-update.json`;
the original baseline receipt is preserved.

## Deliverables

| File | Review purpose |
| --- | --- |
| `package-manifest.proposed.json` | Concrete neutral name/version/description/repository metadata; publication remains blocked by `private: true`; license deliberately absent |
| `CHANGELOG.proposed.md` | First-release notes with supported behavior and explicit profile limits |
| `MIGRATION.proposed.md` | Exact private-artifact to registry adoption and import mapping; no user-data or request-identity reset |
| `public-exposure.md` | Public exports, internal files visible in the archive, and two concrete public source-origin choices |
| `release-route.md` | Existing Foundation tools, native qualification, SBOM and provenance integration; no invented publish CLI |
| `sbom-steps.proposed.yml` | Read-only extension of the existing qualification job using Foundation's pinned upstream SBOM action |
| `shipped-files.json` | All 28 paths, bytes, modes, hashes, entries and original qualification bindings |
| `dependency-licenses.json` | Exact three-package optional peer closure, lock integrity and license-file hashes; fixture dependencies are separately marked |
| `source-exposure-inventory.json` | All 98 tracked source paths at the baseline; no assertion that complete Git history is cleared for public exposure |
| `release-checks-reference.json` | Actual published Release Checks 0.1.0 archive identity, public declarations and inspected provenance |
| `release-checks-execution.json` | Actual public-root/conformance execution: 12 expected cases, malformed-input refusal, blocked private deep import and unchanged package-file hashes |
| `qualification-update.json` | Later reviewed-source and successful resulting-main qualification, with independently verified artifact bindings; no final release claim |
| `sources.json` | Exact consulted source revisions, blobs and official provider references |

## Entry and dependency boundary

| Selected entry | Runtime values | Qualified external closure |
| --- | --- | --- |
| `sync-foundation` | `settleUpload` | None |
| `sync-foundation/powersync` | `createPowerSyncUploader`, `createPowerSyncConnector`, `UnsupportedCommandTransactionError` | `@powersync/common@2.5.0` |
| `sync-foundation/get-modular` | `createPowerSyncGroup`, `PowerSyncConnectorContract`, the same error-class identity | Common plus `@get-modular/assembly@0.8.0` and its dependency `@get-modular/core@0.8.0` |

All three external packages declare Apache-2.0 and carry their own inspected
LICENSE files. No NOTICE file was found in their installed package roots. They
are consumer-installed peers, not vendored files in the SDK archive. This does
not select a license for Sync Foundation. Its manifest and archive currently
contain neither a license declaration nor a LICENSE/NOTICE file.

The optional peer ranges remain `^2.5.0` and `^0.8.0`; evidence qualifies the
exact versions above. Get Modular declares Node `>=24.18.0 <25 || >=26.10.0 <27`.
Sync's actual qualification uses Node 26.11.1. The workspace's build-tool pin
must not be silently turned into an untested SDK runtime support claim.

The native PowerSync SDK, web SDK, PostgreSQL client, Playwright, Workbox, Sharp,
LMU artifact and browser WASM belong to the qualification Host closure. Their
actual source-lock and native journey evidence remain applicable; none is a
mandatory runtime dependency of this SDK package. A source/build SBOM and an
SDK archive SBOM have different subjects and must be labeled accordingly.

## Naming decision

Central [Universal tooling and discoverability](https://github.com/agent-teams-ai/.github/blob/14a30449f4dc9736fd680b62aa3ea86567cc10e5/docs/engineering-quality-standard.md#universal-tooling-and-discoverability)
requires purpose-based public package/API/configuration names. Its preservation
rule applies to already published identities. The current private 0.0.0 package
does not establish such a public identity.

Read-only public npm registry requests returned 404 for both
`@agent-teams/sync-foundation` and `sync-foundation`. A public 404 is not a
namespace reservation or proof of maintainer rights. The proposal uses the
neutral name because it describes the library and matches the existing contract
IDs. Choosing that first public coordinate belongs in the final release
decision; no separate rename permission is needed merely to prepare this draft.
Existing GM owner metadata identifies the implementation's owner and requires
no consumer organization account. This proposal preserves those owner facts,
contract IDs, revisions and persisted application identities.

## Completion boundary

The release proposal and baseline inventory are complete. Private engine/checker
and read-only SBOM workflow integration are implemented as a new candidate.
Their current checks and hosted receipts must be observed separately. License
materialization, final public archive generation/signing and registry readback
remain outstanding; they are not described as an npm-token blocker.
The concrete next engineering steps and the owner-dependent steps are separated
in `release-route.md`.

Publication of this SDK would still not close product adoption, production
Identity/access policy, long-offline retention, restore, or operational recovery.
Those remain separately tracked subsequent product outcomes. The accepted
current phase is library/contracts/UX and private reference E2E; public release
was explicitly deferred and does not block that phase. These fixtures do not
establish a production product deployment.
