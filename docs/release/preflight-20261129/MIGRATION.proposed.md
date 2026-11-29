# Migration proposal: qualified private archive to the first registry release

This migration is prepared for the proposed `sync-foundation@0.1.0` identity.
Execute it only after the exact public version, registry integrity, trusted
provenance and source bindings are verified. The baseline private archive is
still `@agent-teams/sync-foundation@0.0.0` and must not be represented as an npm
publication.

## Import mapping

| Qualified private import | Proposed public import |
| --- | --- |
| `@agent-teams/sync-foundation` | `sync-foundation` |
| `@agent-teams/sync-foundation/powersync` | `sync-foundation/powersync` |
| `@agent-teams/sync-foundation/get-modular` | `sync-foundation/get-modular` |

Export names and behavior remain as listed in `shipped-files.json`. Do not
replace a public import with an internal `dist/features/...` path. Closed export
maps remain the supported consumption boundary even though implementation files
are visible in the archive.

Choose the same profile as before. Portable consumers install only the SDK.
PowerSync consumers provide the qualified Common SDK/selected database host.
Get Modular consumers additionally provide Assembly; Core is Assembly's normal
dependency. Keep exact consumer lock pins and qualify any later peer update.

The eventual install operation is an exact package pin, for example
`pnpm add --save-exact sync-foundation@0.1.0`. This is an instruction for the
future verified release, not a claim that the coordinate is available now.

## Source changes prepared for review

The baseline has SDK identity references in the package manifest/README,
`architecture/foundation/source-dependencies.yaml`, the integration quickstart,
`tools/check-packed.ts`, the fixture manifest, and these fixture consumers:
`portable-consumer.ts`, `notes.ts`, `notes-client.test.ts`, `templates-sync.ts`,
`template.test.ts`, `recovery.test.ts`, `lmu.test.ts`,
`notes-recovery.composition-contracts.ts` and `notes-recovery.upload.ts`.

Update those SDK references as one reviewed change, then regenerate the native
lock with the unchanged package manager/policies. The private workspace name
`@agent-teams/sync-foundation-workspace` is not itself a published package; a
blind repository-wide text replacement is inappropriate. Preserve historical
archive receipts, changelog evidence and exact old import spellings in migration
documentation.

The release checker enforces version-only manifest transitions. License,
package-name, export or visibility preparation belongs in accepted source
metadata before the checker freezes the actual version operation; those changes
must not be disguised as a permitted version-only diff.

## Data and operation identity

Changing the package import coordinate does not authorize a data reset. Retain
the original request IDs, immutable admitted payloads, current account/target
partition, native queue, receipts, draft revisions and database files. Keep the
same GM contract ID/revision and correct Host lifecycle. Do not clear OPFS,
create a second queue or manufacture replacement request identities to make a
package update succeed.

The Notes and Template factories remain feature-owned reference code; installing
the SDK does not install those domain APIs. Product adoption needs an actual
owner's command/receipt and projection integration. A renamed fixture package
cannot serve as proof that a production product adopted offline behavior.

## Evidence reuse and final checks

Use the existing packed-consumer machinery against the final exact release
archive, with all 26 dist-file digests compared to its reviewed build. Preserve
portable import isolation, installed strict compilation, native queue/receipt
semantics and independent owner journeys. Reuse current results for unchanged
baseline bytes; the final release archive's changed manifest/license/docs and
any intervening source changes require their own package and input binding.

After publication, compare the registry tarball bytes/SRI to the authorized
archive, verify the exact signed source/workflow and perform one clean external
installation by exact registry version. Replace temporary file-archive wiring
only after those postconditions pass. Registry response ambiguity requires
readback/reconciliation of the same version, not a second publish or bump.
