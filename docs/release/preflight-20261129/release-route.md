# Release route proposal and executed public-tool proof

This file records the release preflight and its bounded private qualification
successor. PR #5 retained the original proposal. The current reconstructed
candidate implements the accepted development qualification described in the
[private release plan](../../plans/private-release-qualification-plan.md).
It keeps the current private guard intact and enables no publication.
All cited Foundation source was inspected at main
`3b9567633362e31834536c43a430389151481e5b`.

The current two-helper Host freezes the actual official Changesets 3.1.0 plan
before version, checks every nonempty generated changelog line, and passes
independently read manifests/diff to Release Checks 0.1.0. A fresh SDK export
tamper must reject against those same frozen inputs. Source bytes/modes are
checked before and after; CI additionally requires a clean declared source SHA.
The reconstructed local runner passed the official private engine operation
and public positive/export-tamper negative controls with unchanged source
bytes/modes. The same route subsequently passed in clean-source run 46266366712
at `4b5a9840808a287b22cd060a1e3ac9d7c9974afe`, together with full native,
installed, PostgreSQL and Chromium qualification. Artifact inspection then found
that SDK SPDX needed the explicit installed-package cataloger; the corrected
workflow asserts the actual npm component. The successful `90c6e6df` receipt
is recorded in PR #6; subsequent review fixes need their own qualification,
and the resulting-main receipt follows merge and verification.

## Reuse the actual supported boundaries

| Capability | Actual reusable route | Application to Sync |
| --- | --- | --- |
| Candidate relation | Public `@agent-teams/release-checks@0.1.0`, `checkReleaseCandidate` from the root export | A small development-only Sync Host supplies actual accepted inputs, an official engine plan and an independently observed candidate. The library compares those facts; it does not generate or authenticate them. |
| Existing code/package qualification | Sync's current `pnpm check`, including `tools/check-packed.ts` and the exact installed independent Hosts | Keep the existing locked native/PG/PowerSync/Chromium route. Attach final artifact hashes and additional supply-chain outputs to that same exact-source run. |
| SBOM | `anchore/sbom-action@dfcb83b97731532d72be422cbc51ee64adb6fd56` (v0.24.4), explicit Syft v1.57.2, SPDX JSON | The existing workflow inventories separate SDK archive and source/build subjects, with dependency-snapshot and release-asset upload disabled. Hosted outputs remain separate evidence. |
| Provenance/publication | Official npm Trusted Publishing from an approved public source repository and a protected GitHub-hosted workflow | Bind the exact repository/workflow to the chosen namespace. Retain and verify the final archive SRI, provenance subject/source and registry readback. Publication is a separate approved action. |

The current Foundation root package installed here is 4.0.3. Its manifest does
not expose a generic release publisher, and no nonexistent `foundation release`
command is proposed. Its main-repository `tools/release-profile.mts` and
`scripts/release-publish.mjs` have Foundation's own Bun source custody, closed
package catalog and bootstrap rules. They are reference owner implementations,
not portable APIs to deep-import or copy into Sync wholesale.

## Public Release Checks: actual execution

The public registry currently publishes `@agent-teams/release-checks@0.1.0` as
latest. Its archive was downloaded and matched its native SHA-512 integrity;
its SHA-256 is
`1df4ca8f09ab87befeb65902abc23624a478ac931466c5acd33564973d40fceb`.
It has no runtime or peer dependencies. Inspected SLSA metadata points to
Foundation source `23b5a885ba46a2b43b5715ce82db28fcf04f2175` and
`.github/workflows/release.yml`. Digest and statement inspection are not a
claim of independent Sigstore signature verification.

Node 26.11.1 executed the unchanged archive through its declared root and
`./conformance` exports using normal package self-reference resolution. All 12
public cases matched their independently supplied expected outcomes, codes and
package changes: four passed relations and eight expected rejections. A
malformed request returned `input.invalid`, and a private deep import was
refused. All 44 extracted package files retained their original hashes. No
installer, dependency lock or current repository file was changed.

See `release-checks-reference.json` and `release-checks-execution.json`. These
results prove the actual published tool contract is callable in the chosen
runtime. They are not a Sync release-candidate check, an executed Changesets
plan, a clean installed consumer test, or publication permission. Old Foundation
admission prose that still describes this package's supported release as
pending is historical and must not override current registry evidence.

## Exact input obligations for the small Sync Host

The public operation accepts `unknown` and requires schema version 1. Its typed
root exports include `ExpectedInputs` and `ObservedCandidate`.

| Input | Required actual observation |
| --- | --- |
| `expected.binding` | Immutable source identity/digest; engine identity/digest; config, package-inventory, policy, intention-set and frozen-plan digests |
| `expected.packages` | Complete three-package census: repository root, SDK and fixture, with actual roots/manifest paths, public/private classification, version eligibility and full accepted manifests |
| `expected.intents` and `expected.plan` | The actual official engine's release records, old/new versions, direct intent links and explicit consumption; retained/ignored and unchanged `none` records stay visible |
| `expected.permittedChanges` | Exact paths, kinds, before/after leaf type/mode and the named existing content authority for each nonmanifest output |
| `observed.*` | Independently re-read bindings, complete manifests, intent consumption and complete filesystem/Git diff; never copied from expected values to manufacture a pass |

Digests use `sha256:` and 64 lowercase hex characters. Repository-relative paths
and exact absence/type/mode are part of the contract. The checker does not read
the filesystem or authenticate a GitHub/CI claim. It permits only the planned
version change in a manifest: name, license, exports, dependencies, scripts,
visibility and every other semantic field must otherwise remain equal.

Observed rejection codes include `package.unknown`, `binding.mismatch`,
`manifest.content-changed`, `plan.version-mismatch`, `intent.consumption`,
`diff.unexpected` and `identity.duplicate`. No classification label grants an
exception. Prepare approved initial metadata as its own normal reviewed source
change; then freeze and check the real version operation. Do not force this
library to approve a license/name/private-flag edit as version-only work.

Changesets remains the version/changelog engine. The inspected Foundation owner
pins 2.31.1; the official registry currently reports eligible stable 3.1.0,
published 2026-11-27, with a Node range including 26. The old Foundation pin is
not a reason to install an arbitrary older version in a new consumer. Select
the eligible version through the actual shared Stack/owner admission and
qualify its real plan through the owner admission. The original preflight did
not install Changesets or claim a Sync engine plan. The current private
qualification successor pins Changesets 3.1.0 and Release Checks 0.1.0 as
development dependencies and records its own exact execution receipt.

## Concrete small workflow

1. Keep qualification and preparation read-only with respect to the registry.
   Use the existing exact-head checkout, Node/pnpm pins, frozen source lock and
   current native job. Add the source/SDK SBOM outputs after its already packed
   artifact, without another installation or duplicate database/browser suite.
2. In a release preparation change, bind the actual final reviewed source,
   complete package census, selected engine and explicit minor intention. Have
   the official engine derive the first 0.1.0 version. Apply the public pure
   checker at preparation and final-current-head review; keep license/identity/
   exposure preparation outside its version-only relation.
3. Materialize the final accepted license, metadata, README/changelog and public
   source origin. Generate the exact release archive; retain every file hash,
   archive SHA-256/SRI, source/lock/tool identities and the genuine signed build
   provenance. A private 0.0.0 qualification receipt cannot sign a different
   0.1.0 archive or a new source origin.
4. Reuse the existing packed-host gate for that final archive and carry its
   actual success into a concrete publication approval request. Keep a separate
   disabled publication job/activation boundary; do not release `private: true`
   or perform a registry write as part of this proposal.
5. After explicit approval, the protected public-source workflow publishes the
   one reviewed archive through supported npm authentication. Read back exact
   version, final tag, SRI, archive bytes and signed source/workflow, then perform
   the exact registry consumer adoption. On an ambiguous outcome reconcile the
   same immutable version; never retry publication blindly or bump around it.

The workflow has one package, one ordinary manager, one version engine and one
pure relation checker. It needs no copied Foundation monorepo publisher,
alternative retry system or general release framework.

## First namespace and provider facts

Read-only public metadata currently returns 404 for both names under review.
This does not prove ownership, permission denial or missing credentials.
Official [`npm trust`](https://docs.npmjs.com/cli/commands/npm-trust/) requires an
existing package and maintainer authority. Official
[staged publishing](https://docs.npmjs.com/staged-publishing/) supports new
packages, but creates a publicly visible `0.0.0-stage` placeholder immediately.
Therefore staging is a registry/public-exposure action and cannot be used as a
harmless pre-approval dry run. The chosen initial namespace route needs its own
actual provider observation after the identity/exposure decision; Foundation's
closed bootstrap catalog is not blanket authority for Sync.

Trusted Publisher setup and its first successful use are different facts. Npm
documents a two-day validation window for newly configured relationships; do
not provision a timed relationship or temporary credential long before the
approved artifact is ready. No token was requested or provisioned here.

## Current phase and subsequent publication preparation

PR #5's resulting-main run and exact private archive were verified. The reviewed
private version-engine/candidate Host and read-only SBOM workflow are now
implemented. PR #6 records current-source evidence; corrected-head and
resulting-main receipts are added only after their own verification. The current
private/reference phase does not require a public package
coordinate, production deployment or a new product frontend.

For the subsequent issue #2 milestone, prepare the chosen public-source tree
inventory, consumer README and final source/archive evidence. Inspect current
and historical disclosure risks for the selected exposure route while preserving
the historical receipts. Keep the private guard until the concrete publication
is approved.

The actual project license text, first public identity and public source
exposure need owner decisions for that later milestone. Final publication
approval follows the completed concrete artifact. Ordinary implementation,
failed checks or a pending CI run are engineering work; neither these future
choices nor unselected product deployment are blockers of this reference phase.
