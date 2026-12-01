# Private release qualification

Status: accepted bounded development qualification; reconstructed candidate,
2026-11-29. The earlier source review does not qualify reconstructed bytes.

## Result and boundary

Exercise the published Release Checks 0.1.0 API with the actual Changesets
3.1.0 engine and this repository's complete three-manifest census. This is a
private qualification in disposable Git, with no remote or registry write.
The real source keeps its names, versions, license state and private guards.
Public identity, license, source exposure and publication remain the separate
owner decisions recorded in the existing release preflight.

The existing private SDK receives one TEST minor intention. Changesets derives
SDK 0.0.0 to 0.1.0 and dependent qualification fixture 0.0.0 to 0.0.1; the
workspace root remains unchanged. None of these packages is ignored. The TEST
configuration uses privatePackages.version=true, privatePackages.tag=false,
commit=false, access=restricted, baseBranch=main, format=false and the public
default changelog implementation.

## Two owned helpers

The development-only tools/check-release.ts coordinates one qualification.
tools/release-observation.ts reads actual file bytes, modes, manifests and Git
facts. Neither becomes SDK runtime code or another release engine.

1. Capture the actual source HEAD, dirty state, complete source file identities,
   three manifests, native workspace selector and native lock. CI requires the
   declared SYNC_QUALIFICATION_SOURCE_SHA and a clean exact source checkout.
   Local dirty evidence is labeled explicitly.
2. Provision disposable Git outside the source checkout, without a remote.
   Direct Git and CLI children share an isolated environment: inherited Git
   selectors and NODE_OPTIONS/NODE_PATH are removed; global/system config,
   templates, hooks and signing are isolated. HOME is never repurposed.
3. Run the installed official bin.js status --output, writing its output outside
   the candidate. Verify status leaves candidate bytes and modes unchanged.
   Freeze the official plan, expected inputs and exact permissions before
   version. The official version command recomputes from unchanged inputs;
   there is no invented version --plan argument.
4. Independently enumerate the complete resulting tree, diff, manifests, modes
   and consumed intention. Call the public checkReleaseCandidate API. Verify
   every nonempty line of both generated changelogs against the real temporary
   commit, original intention and planned versions.
5. Add a fresh SDK export in the disposable candidate and independently observe
   it again against the same frozen inputs. Require manifest.content-changed.
   Preserve and compare the original source bytes/modes before and after.
6. Record the actual engine entry fingerprint, native lock, inputs, candidate
   observations and both reports in release-qualification.json under the existing
   SYNC_QUALIFICATION_OUTPUT, using the ignored .qualification directory or an
   external evidence directory. A relation report does not prove publication.

test:release follows installed service qualification in the existing pnpm check;
it does not repeat database or browser journeys. The two helpers receive the
existing strict compiler, typed lint and source/topology coverage.

## Read-only workflow extension

Keep contents:read and the existing 20-minute qualification job. After the
already qualified archive exists, use
anchore/sbom-action@dfcb83b97731532d72be422cbc51ee64adb6fd56 (v0.24.4), with
explicit Syft v1.57.2, dependency-snapshot:false and upload-release-assets:false.
Produce separate SPDX subjects: the exact extracted SDK archive and the complete
source/build checkout. Their names bind the qualified source SHA. Observe the
actual hosted receipts/SPDX before claiming qualification.

The SDK scan uses an SDK-only `select-catalogers` configuration to add
`+javascript-package-cataloger`. In pinned Syft 1.57.2, directory defaults
select the JavaScript lockfile cataloger; the package manifest cataloger is
selected for installed/image inputs. The extracted SDK has no lockfile.
Keep all default directory catalogers and add the manifest reader; do not
insert a package into the generated SPDX or infer its identity from a label.

Before extraction, compare the actual archive SHA-256 to `installed-hosts.json`.
Use the action's supported `config` and `output-file` inputs. Check its emitted
SPDX with `jq -e`: exactly one component with a PURL must exist, and its npm PURL,
name and version must match the extracted manifest. A directory-only document,
wrong package/version/PURL or the separate source/build dependency inventory
must fail this check. The source/build scan keeps its separate default selection.

The selection follows the pinned upstream
[task registration](https://github.com/anchore/syft/blob/v1.57.2/internal/task/package_tasks.go),
[manifest reader](https://github.com/anchore/syft/blob/v1.57.2/syft/pkg/cataloger/javascript/cataloger.go)
and [action inputs](https://github.com/anchore/sbom-action/blob/dfcb83b97731532d72be422cbc51ee64adb6fd56/action.yml).

## Required evidence

The reconstructed code needs new independent review, strict/static checks,
actual official-engine positive and export-tamper negative results, and the
existing complete source/installed/native/Chromium CI. The installed lock
restoration retains 688 prior package/snapshot records and adds 32 for the two
exact development dependencies; the recovered lock SHA-256 is
7f97721c2fbc24b03950ce1fbf451d0796e96582b7b262e6f7d7bc834e38c474.

The existing preflight evidence remains historical. Update status links without
relabeling an old private artifact as a final public release or signed archive.
