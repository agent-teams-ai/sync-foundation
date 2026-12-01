# Proposed public exposure

Status: explicit review list, not publication approval. The actual GitHub
repository is still private and reports no license. The draft package remains
private. Source and archive inventories refer to the verified 2c20ef5 baseline.
The later qualified 5f600c8 source produced the same SDK archive; its exact
receipt and merge pointer are recorded in `qualification-update.json`.

## Package exposure

`shipped-files.json` enumerates every existing archive member. The proposed
first public package exposes:

1. The 26 compiled JS/declaration files under `dist`, including internal
   implementation files. Export-map restrictions prevent supported deep
   imports; they do not make these archive files confidential.
2. The manifest: public package coordinate, version, description, export map,
   optional peer ranges and exact development peer pins. Existing architecture
   metadata identifies an owning ADR. The proposed repository/homepage/issue
   URLs must point to the actual approved public source origin.
3. The revised package README, release changelog and the owner-selected LICENSE.
   A NOTICE file is added only for actual applicable notices; this proposal
   does not invent one or choose the project's license.

Public APIs are the three closed entries in `shipped-files.json`. The actual
contract ID remains `sync-foundation/powersync-connector`, revision 1. Module
IDs and owner metadata remain visible in returned Get Modular declaration
types. The implementation owner label is not a requirement for consumers to
have an Agent Teams account or governance installation.

No Notes/Template factories, browser UI, service worker, fixture database,
PowerSync service image, native SQLite binding, WASM, test key, local path,
lockfile, LMU archive or product deployment is part of the SDK tarball.
Public source exposure below is broader than that package boundary.

## Public source/provenance options

Official [npm trusted-publishing documentation](https://docs.npmjs.com/trusted-publishers/#automatic-provenance-generation)
states that its automatic provenance requires a public package and public source
repository. Publishing from a private repository does not generate provenance.
Disabling provenance is not proposed as a workaround.

| Option | Concrete exposure | Consequence |
| --- | --- | --- |
| A: approve the existing source repository for public visibility | All 98 baseline tracked paths in `source-exposure-inventory.json`, subsequent approved release changes, and the repository's Git history and associated public GitHub surfaces | Retains the current repository/workflow/source identity. Full-history and repository-surface disclosure review is required before changing visibility; the tarball inspection alone does not clear it. |
| B: approve a new public source origin containing a reviewed current-tree snapshot | The same complete, buildable current source-tree inventory plus accepted release metadata, license and workflow; no automatic transfer of private Git history, discussions or old artifacts | Requires an explicit source-origin choice, a new immutable public source commit and its own build/provenance/qualification binding. Preserve the private baseline receipt separately. Do not publish an incomplete `dist` mirror while claiming provenance for omitted source/build inputs. |

These are bounded source-disclosure choices, not a proposal to build another
platform or repository framework. Neither option has been executed. A final
package's `repository.url` must exactly match the workflow's approved source
repository; changing only that string does not establish source provenance.

The current source path inventory is complete for its commit. It is not a
complete historical secret scan, an approved license grant, or an authorization
to disclose every old GitHub artifact. Those claims are deliberately absent.

## Owner decisions to request after independent preparation

| Decision | Concrete proposal/input | What cannot be inferred |
| --- | --- | --- |
| Project license and copyright text | Select the exact SPDX expression and approved LICENSE text for this SDK/source; upstream peer-license evidence is already retained | Peer packages being Apache-2.0 does not license new Sync code. Repository ownership alone does not choose a license. |
| First public coordinate | `sync-foundation@0.1.0`; neutral purpose-based name, existing subpaths and contracts preserved | Public registry 404 does not prove reservation or publishing rights. The current private `@agent-teams/...@0.0.0` is not established public release history. |
| Public source exposure | Choose A or B above, with the full enumerated tree and appropriate repository/history scope | A request to finish code/E2E does not by itself disclose a private repository. |

Once those values are settled, finish the reviewable exact release artifact and
its required checks before seeking the separate explicit publication approval
already required by [issue #2](https://github.com/agent-teams-ai/sync-foundation/issues/2).
The question is about these concrete choices, not permission to continue
ordinary implementation work. Provider permissions/authentication should be
checked against the selected actual namespace; no missing-token blocker has
been established.
