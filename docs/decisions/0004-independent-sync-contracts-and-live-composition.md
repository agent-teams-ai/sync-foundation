---
id: ADR-0004
type: adr
status: accepted
owner: architecture
summary: Retain independent semantic contracts and an optional finite GM/LMU composition with a borrowed Host-owned database.
---

# ADR-0004: Independently authored Sync connector contract and finite live composition

Status: accepted direction; runtime qualification is scoped to the evidence recorded in D18 and D19.
Owner: architecture / Sync Foundation.
Refs: D18 plan, #8, owner instruction to align with the TypeScript Foundation template.

Keep the semantic contract-only package independent of implementation. Add its
optional GM descriptor entry, with no feature behavior. The single public SDK
artifact embeds the compiled contract closure and exposes an inert
`./get-modular/contracts` entry. The old GM entry reexports the same descriptor
identity. The private contract-only archive is separately installed; a second
public npm coordinate is not part of this delivery.

Use the selected CMS pin and explicit profile in
`architecture/foundation/feature-modules.json`. The finite live entry borrows
one Host-owned database. Host chooses admitted connector implementations and
owns credentials, compatibility, publication authority, and receiver checks.
GM prepares and builds the selected entry; LMU owns invocation and generation
custody through native Resources. A single finite-operation upload gate belongs
to this preparation scope and returns an explicit busy result. No code loader,
automatic retries, competing uploader, state transfer or product adoption.

The LMU producer's [registry release run 49031265815](https://github.com/agent-teams-ai/live-module-updates/actions/runs/49031265815) published the exact 0.4.0 version at 2026-12-12 21:57:13 UTC and passed both installed-consumer jobs before promotion. The [signed producer provenance](https://search.sigstore.dev/?logIndex=4372035608) and the retained registry-integrity lock identify the selected artifact. The version has now aged past pnpm 11's default 24-hour window; remove the temporary version-specific age exception and requalify under the ordinary supply-chain policy. No release-age waiver is authorized for the resulting source.

The public LMU 0.4.0 profile requires its qualified Node runtime (26.12.1 in
this repository). Static consumers need not install it. Its finite invocation
does not replace an already connected PowerSync network session. The ordinary
browser/Electron app stays on its explicit static composition until that
runtime's live connection/worker handoff and current-owner fences are proven.
This is a bounded fallback owned by the reference Host, not a general restart
requirement for compatible live finite operations.

The exact release is a 0.4.0 candidate. Existing npm 0.3.0 bytes and release
policy are unchanged. Read the [D18 plan](../plans/sync-live-composition-alignment.md)
and actual CI before claiming readiness.

D18's [qualified main run](https://github.com/agent-teams-ai/sync-foundation/actions/runs/49182930731) establishes the finite profile only. D19 extends that boundary; consult its [execution ledger](../plans/sync-foundation-conformance-and-platform-completion.md#12-execution-ledger-update-on-evidence-not-elapsed-time) for separately observed connected Node, browser-worker and durable restart evidence. No unqualified runtime is promoted by ADR acceptance.
