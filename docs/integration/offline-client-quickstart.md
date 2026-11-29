# Offline client quickstart

Use the public upload adapter with a feature-owned headless client and a Host
that owns storage and scope. The runnable Notes and Template integrations are
reference consumers. They establish foundation behavior; actual product adoption
and public publication have their own gates. Read the
[contracts](offline-client-contracts.md) and [current qualification record](qualification.md)
alongside the compiled sources below.

## 1. Choose the smallest public surface

| Entry | Use it for | Source exercised by qualification |
| --- | --- | --- |
| `@agent-teams/sync-foundation` | Portable `CommandUpload` / `PendingUpload` ports and `settleUpload`, without engine or Host ownership | [Portable settlement tests](../../packages/sync-foundation/tests/features/command-upload/settlement.test.ts) |
| `@agent-teams/sync-foundation/powersync` | `createPowerSyncUploader` or `createPowerSyncConnector` over the Host's native PowerSync database | [Notes connector](../../fixtures/powersync-node/notes.ts), [Template journeys](../../fixtures/powersync-node/template.test.ts) |
| `@agent-teams/sync-foundation/get-modular` | Optional typed `createPowerSyncGroup` and `PowerSyncConnectorContract` at an existing GM composition seam | [Template group](../../fixtures/powersync-node/templates-sync.ts) and its missing/incompatible-provider E2E |

The portable entry supplies settlement order, not a database, retry queue or
network requirement. Fully Local ownership remains possible. Use the exact
reviewed private archive and frozen consumer lock through the
[installed-artifact route](../../tools/check-packed.ts); public npm release is
still [#2](https://github.com/agent-teams-ai/sync-foundation/issues/2).
Do not substitute a mutable branch or a guessed published package version.

The reference implementation includes domain SQL, durable authoring, access,
rendering and qualification setup. Its measured footprint is recorded in the
[delivery plan](../plans/offline-client-contracts-plan.md#compared-delivery-shapes).
Those complete reference features remain separate from the small public SDK;
an adopting feature supplies its own existing owner contracts and storage.

## 2. Wire the owner, then render its feature contract

1. The Host opens one durable database for the captured principal and Target.
   [Native Notes setup](../../fixtures/powersync-node/client.ts) initializes its
   actual schema; [the browser Host](../../fixtures/powersync-node/browser.ts)
   owns its OPFS database, access state, connection and update lifecycle.
2. The feature owns its schema, immutable command decoder, receiver call and
   durable receipt mapper. Notes supplies these through `uploadOptions`;
   Template supplies `templateUploadOptions` and its independent
   [SQLite receiver](../../fixtures/powersync-node/templates-owner.ts).
3. Choose ordinary `createPowerSyncConnector` construction or the existing GM
   group. Supply scoped credentials at the Host edge. Keep one exclusive uploader;
   native PowerSync owns durable command delivery and retry.
4. Construct [`createNotesClient`](../../fixtures/powersync-node/notes-client.ts)
   or [`createTemplateAuthoring`](../../fixtures/powersync-node/templates-client.ts)
   over the borrowed store. These are reference feature factories, not package
   exports or a shared universal entity API.
5. Give the renderer only its feature contract.
   [The reference UI](../../fixtures/powersync-node/browser-ui.ts) uses Notes
   read/watch, draft, submit, conflict and export methods without SQL imports.

The [native Notes journey](../../fixtures/powersync-node/notes-client.test.ts)
and [independent Template journey](../../fixtures/powersync-node/template.test.ts)
are compiled examples of save, admit, repeat, settle, reopen and close.
Reuse their public SDK entrypoints and owner separation; supply your product's
actual command/receipt semantics instead of copying its SQL into a generic SDK.

## 3. Make the visible states precise

| Durable fact | Useful UI meaning and next action |
| --- | --- |
| A successful draft save | “Saved on this device.” Keep the returned draft revision for the next expected-revision save. |
| An admitted command | “Waiting or outcome unknown.” Retain its original identity; continue editing a distinct draft. |
| A Notes `committed` receipt, projection not yet observed | “Accepted; waiting for the updated view.” Keep the accepted command and any newer draft visible. |
| Authorized projection at the accepted revision or later | The Notes submission is `observed`; this says nothing about whether a newer draft was sent. |
| A Notes conflict | Retain the user's text; inspect current authorized data and explicitly call `resolveConflict` for the chosen draft and observed revision. |
| A business denial | Explain the owner refusal and preserve recoverable work. HTTP 401/403 instead updates access and leaves the uncertain queued command pending. |
| Template `created` or `denied` | The independent SQLite owner settled that creation; Template has its own create-only result model. |
| Storage, capacity or unsupported-version refusal | Show the typed reason and the qualified recovery action; do not display an empty successful view or claim an unsaved edit is durable. |

Read the current view before editing. A late autosave must use its original
expected draft revision and receive a stale-draft refusal if newer input exists.
Submitting a retained draft revision again returns the same request identity,
even after its native queue entry has settled. A stale revision without a retained
mapping refuses. Neither a timeout nor an empty queue proves owner observation.
Template `readDraft` returns the current draft and latest retained creation in
one snapshot, so reopening D2 can still show D1's request and outcome.

## 4. Scope, access and close belong to the Host

Capture principal, Target and store when opening the Host; operations do not
take a replacement account argument. Notes checks the Host's current access
decision around asynchronous reads and observer delivery. The TEST access Host
exercises known expiry/revocation and same-identity refresh; production Identity
and its cached-access horizon remain a product integration.
Unknown remote revocation while disconnected is enforced on reconnect.

On close or account switch, fence the old renderer, seal authoring, settle local
calls and stop observation. The feature's `close` preserves its borrowed database.
The acquiring Host disconnects its uploader and closes its own resource.
Keep the old scope's queue durable; never retag it for the next account.
A failed native close keeps that scope sealed and blocks opening another one.
The reference UI exposes an explicit retry of cleanup; successful cleanup steps
are not repeated, and reopening requires the native database to close successfully.
A canceled UI wait does not cancel an already admitted command.

## 5. Reopen, update and recover

[The production build](../../fixtures/powersync-node/browser-build.ts) uses Workbox
to precache the shell, worker and WASM within finite budgets. Credential and
command responses have no runtime cache route. Initial installation needs
network; offline startup applies after the application has been installed.
[The browser journey](../../fixtures/powersync-node/browser.test.ts) terminates the
whole browser process and reopens the same profile offline before navigation.

Accept a prompted app update after saving local input and sealing the old Host.
Pending commands stay in their original durable store; update does not wait for
remote drain. The qualified transition is the actual built v1-to-v2 reference,
including the additive nullable annotation field and unchanged command identity.
An unknown future format refuses authoring while authorized readable fields can
still be exported. The export marks incomplete understanding; it contains user
content and format metadata, not credentials or an executable continuation.
After a rejected storage write, keep the last saved revision and the unsaved
editor text distinct. Recovery never starts by deleting an unknown queue head.

## 6. Limits and the acceptance route

Notes admits eight live drafts and eight native pending commands, with titles
limited to 256 UTF-16 code units. Settled admission/receipt mappings are retained
and are **not bounded by those two limits**; this reference does not implement
production history retention or compaction. Template holds one mutable draft,
a 256-code-unit name and eight retained/admitted creations in total. Existing
draft editing remains available when new admission is full.

Use the pinned runtime/package manager from [the manifest](../../package.json),
then `pnpm install --frozen-lockfile` and `pnpm check`. The service/browser
portion needs the isolated service prerequisites in [qualification](qualification.md).
Its exact packed-artifact checks, real browser process restart and v1/v2 build
evidence establish the supported tuple. This guide alone is not an executed PASS.

## 7. Product adoption remains concrete work

The planned future frontend owns drafts/UI; Orchestrator Work Coordination owns
its admitted metadata commands, receipts, opaque ETags and Operation handles.
Choose that exact materialized slice before expanding greenfield implementation.
Legacy Desktop remains reference-only. The
[whole-goal outcome table](../plans/offline-client-contracts-plan.md#6-explicit-limits-and-production-handoff)
keeps real product adoption, production Identity, long-offline replay/retention,
server restore, storage/service operations and public release #2 open until
their own implementation and end-to-end evidence exist.
