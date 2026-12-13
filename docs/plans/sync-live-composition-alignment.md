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
