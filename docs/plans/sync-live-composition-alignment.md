# Sync live composition alignment (D18)

Status: owner-authorized implementation, pending exact-head qualification.
Baseline: `b0374e4eae27228f2b083497edc729ac8e62fa39`, published SDK 0.3.0. Reference template
[19ceac6](https://github.com/agent-teams-ai/typescript-foundation-template/tree/19ceac62519271914db7058ce59412b5a1a5124e)
and [live-update-first](https://github.com/agent-teams-ai/.github/blob/f3b1505c0f048d64944861c033d6588af6820fb5/docs/architecture/evolution-readiness.md).

## Scope and acceptance

- Preserve neutral settlement, one native PowerSync FIFO, owner receipts and
  existing public 0.3.0 entrypoints. Keep portable consumers free of optional
  engines, GM, LMU and development tooling.
- Author GM descriptors in the independent existing contract-only package;
  expose an inert public SDK subpath from its compiled closure. Preserve the
  single published SDK artifact, not a second independently maintained descriptor
  or an unapproved new npm release coordinate. Test the contract artifact without
  the implementation; test the public contract entry with the same descriptor
  identity as the old GM entry.
- Adopt the template's exact qualified public LMU 0.4.0/GM Resources 0.2.3/
  Conformance 0.5.3 cohort (Node 26.12.1). Keep existing portable package
  semantics; use the template's native lock records only for these changed edges.
- Expose a narrow `./live` preparation adapter over one borrowed database and
  one exclusive uploader for finite operations. Host admits exact candidates
  and owns authority, credentials, durable queue and business effects. GM owns
  preparation/construction; LMU owns publication, invocations, release and
  reconciliation. No registry, automatic retry, alternate queue or updater.
- Preserve the earlier LMU scenario, and execute the new public adapter in the
  independently installed native fixture: actual held A upload after commit,
  useful B credential read, B upload refused while A holds the queue, original
  receipt before completion, next B upload, incompatible candidate, failed
  preparation and precise cleanup. Borrowed data survives both generations.
- Strengthen source/CMS adoption and pin verification, inspect package closure,
  and run all inherited real SDK/Identity/browser/Electron and release checks.

## Review boundaries

1. Ownership: borrowed database must outlive each generation; no generation
   may claim product grants or close the database.
2. Compatibility: existing GM entry remains and uses one descriptor source.
   New APIs are additive; 0.4.0 is a candidate, not another registry write.
3. Lifetime: one preparation per actual uploader; busy is an explicit result,
   not successful queue acknowledgement. Do not use it as a drop-in network
   connector or claim automatic connection hot swap.
4. Dependencies: optional peers only on optional paths; frozen install and
   isolated contracts, native and portable consumers must pass.
5. Scope: no production product repo, EF plugin loader, mobile/desktop matrix
   expansion, generic state migration or arbitrary artifact admission.

Initial sizing: 250–500 production/tooling LOC plus 250–500 tests and
architecture/profile/docs; complexity 8/10, reliability target 9/10,
confidence 7/10 before actual CI. Broader template tooling/Docs migration
must be reviewed against the real Sync fixture graph, not copied blindly.

## Construction signal review — 26 December 2026

The current CMS pin moves from `0a7d5ed2b0a95d517ffcd3dac94373d1164a5f64`
to `053f0577e363ffce7dfd0375d5aefe8824ab6ec5`, retaining complete upstream bytes
with SHA-256 `10ab5f59997da8163b24fdab534d73782ef3bfe0af6365f110f99ad1b8a2de4c`.
Its reviewed delta bounds aggregate unresolved-binding diagnostic candidates;
construction and cleanup semantics are unchanged. The native profile and origin
move together; the source gate continues to verify their identity and bytes.
This does not qualify registry Assembly 0.8.0 at the newly documented diagnostic
ceiling; that source-versus-registry qualification remains with the GM provider.
The single selected connector stays far below the ceiling. Consumer pin review
and this bounded execution are not a claim about the package's upper bound.

`createSyncPreparation` passes its captured native `resources.signal` to Assembly
construction. The real pending-factory fixture checks the signal identity,
retains a native file until settlement and keeps the borrowed SQLite database
usable after LMU cleanup. LMU 0.4.0 closes ingress and waits for preparation; it
does not request cancellation of a running factory. This test records the
selected dependency's behavior and must be revised with a qualified successor.
Calling custody `close()` before the factory settles would violate the CMS, not
prove cooperative shutdown. Pending construction cancellation remains unqualified.

The reusable mechanism belongs to LMU: a stop request and construction-only
signal must reach pending preparation while physical Resources cleanup remains
after settlement. A shared consumer wrapper would duplicate lifetime policy for
two one-argument changes. Native `@get-modular/effect` was considered: typed
failure, native interruption and scoped acquisition benefit a native Effect Host,
but adopting it under this Promise/Resources port would need an explicitly
qualified LMU seam. Keep the existing single native owner and the portable
contract independent of the executor. LMU already owns generation retention;
this adapter needs no second lifecycle-kernel owner.

Sync PR #30 changes the unpublished loader to return a selected entry and Host
ports. Its pending integration must carry this run signal into that same shared
root; this main-based correction does not replace or silently merge that work.

## Native namespace metadata correction — 26 December 2026

The real public Conformance 0.5.3 `checkNamespaces` refused the prior metadata
with `conformance.namespaces.violation` / `owner-authority`. The module and
implementation IDs remain in `sync-foundation/`; the owner label changes from
`agent-teams-sync-foundation` to `sync-foundation`, matching their first segment.
This navigation label grants no business or cleanup authority. Main has one
unique declaration; the PR #30 variant additionally includes its routed entry
and borrowed Host input, for three declarations. All published IDs and capability
revisions remain unchanged. The old published 0.3.0 archive is not rewritten.

The SDK build now checks actual compiled public entries with the native
Conformance API, pins their exact ID inventory and rejects the former owner
label for each declaration. Both fast and full routes run this fresh build;
the CMS command guard rejects removing or replacing that build gate. The new
Conformance edge is fixture-only and reuses the already locked 0.5.3 package.
CMS test/check mapping and the source-bound topology follow the changed profile.
The main and PR #30 variants retain separate tested source and archive identities;
applying a metadata correction requires rebuilding and admitting its new bytes,
not reusing an older artifact on the strength of unchanged IDs.

Actual Core compilation preserves the plan digest across this owner-label fix:
the fixed-entry test profile remains
`gm-plan:v1:sha-256:500bdc89fc4c8afb9ff5bac429fe948aba417e0ec176357649273fa64e4cebac`;
PR #30's routed-plus-borrowed-input profile remains
`gm-plan:v1:sha-256:4794c79ec48c0ba790d9e356c07c317fa58cc217431e17799b747ba792bfbf8e`.
Both comparisons compiled successfully before and after; the new artifact bytes
and the namespace gate, rather than a changed plan digest, establish this correction.

## Get Modular 0.9 and LMU 0.6 review

For the separate 0.5 candidate the CMS pin is
`f9b4a0e679505540c019cfe4a518c3af19698269`, with retained whole-document
SHA-256 `2fd49347b46b6b32c57cf3c04021c66116bbfd21311ef7491e38601918920317`.
ADR-0047 requires validating an explicitly scoped selection before the first
factory. The inline Promise assembly keeps a fully pure selection callable
without a scope. A scoped selection or a union of pure and scoped selections
requires the Host's native Resources. The retained type probes and LMU scenario
check admission and rejection before construction, including a foreign scope.
The accepted ADR-0004 still defines the same feature boundary and lifetime.

The native Effect adapter could supply typed failure, interruption and scoped
acquisition for an Effect Host. This Promise entry already uses the Host's
Resources and LMU settles its generations. Adding another executor at this
seam would require separate interruption and cleanup evidence. Portable contracts
stay executor-independent.

The [LMU 0.6.0 release](https://github.com/agent-teams-ai/live-module-updates/actions/runs/52088063734)
supports Resources 0.3.0. The PostgreSQL fixture pins MikroORM 7.2.14 to satisfy
LMU's exact installed peers. Sync 0.5 remains pending full source, installed
platform and release qualification.
