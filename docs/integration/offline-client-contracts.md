# Offline client contracts — reference integration

Status: materialized reference contracts under the [owner plan](../plans/offline-client-contracts-plan.md).
The source contracts and runnable Hosts are in `fixtures/powersync-node`.
They remain feature-owned reference APIs, not universal Sync package exports or
an adopted Orchestrator service schema. Current-head qualification and product
adoption are separate; consult the PR checks before treating a candidate as tested.
The [D11 plan](../plans/offline-sdk-boundary-completion-plan.md) owns current
callback and failed-opening corrections over the qualified D10 baseline.

## 1. Library refusal and owner separation

The PowerSync public entry exports a typed refusal for its own
unsupported native transaction. Its stable code is
`sync.command-upload.unsupported-transaction`; reason distinguishes cardinality,
table, operation and missing payload. Safe detail is limited to structural facts.
The transaction remains pending, and neither submit nor completion runs.
It does not classify arbitrary owner exceptions or permit deleting/replacing
the queued command. The root portable entry need not import PowerSync.

Portable settlement captures the supplied command value once before awaiting
submission and passes that same value to receipt persistence. The adapter invokes
submission and credential-fetching methods with their original options receiver.
Feature owners still define and preserve immutable command semantics; the SDK
does not clone or freeze their payloads or create a new admission identity.

Feature reasons use their own namespace. A reason carries safe typed parameters
and allowed actions; presentation text is chosen by the renderer. Reasons are
not inferred from error messages. Storage failures produce a typed feature refusal without exposing raw
query/payload/credentials to the UI; the owning Host supplies operational diagnostics.

## 2. Notes: editable metadata with independent durable facts

```ts
/** Reference feature contracts; these are not Sync Foundation package exports. */
type NoteAction = "read" | "edit" | "submit" | "review-conflict" | "export";

type NoteReason =
  | { readonly code: "notes.stale-draft"; readonly currentRevision: number }
  | { readonly code: "notes.pending-command" }
  | { readonly code: "notes.admission-busy" }
  | { readonly code: "notes.queue-capacity" }
  | { readonly code: "notes.draft-capacity" }
  | { readonly code: "notes.unsupported-version" }
  | { readonly code: "notes.storage-unavailable" }
  | { readonly code: "notes.access-expired" }
  | { readonly code: "notes.scope-closed" }
  | { readonly code: "notes.invalid-input" }
  | { readonly code: "notes.projection-unavailable" }
  | { readonly code: "notes.draft-missing" }
  | { readonly code: "notes.conflict-changed" };

/** A missing projection is unobserved data, not proof of deletion. */
interface NoteView {
  readonly noteId: string;
  readonly projection: { readonly title: string; readonly revision: number } | null;
  readonly draft: {
    readonly title: string;
    readonly revision: number;
    readonly baseRevision: number;
    readonly annotation: string | null;
  } | null;
  readonly submission: {
    readonly requestId: string;
    readonly draftRevision: number;
    readonly title: string;
    readonly expectedRevision: number;
    readonly state: "pending-or-unknown" | "committed" | "conflict" | "denied";
    readonly observation: "not-observed" | "observed";
  } | null;
  /** Current actionable restriction without hiding authorized recoverable work. */
  readonly reason: NoteReason | null;
  readonly actions: readonly NoteAction[];
}

type NoteRead =
  | { readonly kind: "available"; readonly value: NoteView }
  | { readonly kind: "unavailable"; readonly reason: NoteReason };

type DraftSave =
  | { readonly kind: "saved"; readonly revision: number }
  | { readonly kind: "refused"; readonly reason: NoteReason };

/** Admission confirms the native durable queue, not remote acceptance. */
type DraftAdmission =
  | { readonly kind: "admitted"; readonly requestId: string; readonly repeated: boolean }
  | { readonly kind: "refused"; readonly reason: NoteReason };

interface NotesClient {
  readonly read: (noteId: string) => Promise<NoteRead>;
  readonly watch: (noteId: string, changed: (value: NoteRead) => void) => { readonly close: () => Promise<void> };
  readonly saveDraft: (input: {
    readonly noteId: string;
    readonly title: string;
    /** Zero is accepted only when no draft exists. */
    readonly expectedDraftRevision: number;
  }) => Promise<DraftSave>;
  readonly submitDraft: (input: { readonly noteId: string; readonly draftRevision: number }) => Promise<DraftAdmission>;
  readonly resolveConflict: (input: {
    readonly noteId: string;
    readonly requestId: string;
    readonly draftRevision: number;
    readonly observedRevision: number;
  }) => Promise<DraftAdmission>;
  readonly exportDraft: (noteId: string) => Promise<
    | { readonly kind: "exported"; readonly format: "notes-draft-v1"; readonly text: string }
    | { readonly kind: "refused"; readonly reason: NoteReason }
  >;
  /** Seal this feature and fence its callbacks; borrowed storage survives. */
  readonly close: () => Promise<void>;
}
```

Names can be refined by strict compilation/review, but their semantics cannot
silently change. Invalid identifiers/text or missing projection/draft use the
explicit feature refusal variants; they do not fall through to success.
The note fixture's numeric revision is not an Orchestrator ETag or Operation ID.

`saveDraft` performs an expected-revision check in the local transaction. A late
save cannot overwrite newer text. A new revision of the latest already committed
draft may start from its accepted base only when the authorized projection still
has that exact accepted revision and submitted title. A newer draft created
before settlement, or a foreign later projection, never changes base implicitly.
`submitDraft` binds the selected revision to
one request identity in existing owner draft/receipt storage atomically with
native enqueue. Repeating it returns that identity even after queue completion;
an expired/stale revision without retained mapping refuses. Do not add a second
retry owner. `resolveConflict` is an explicit new intent against the selected
currently observed revision; repeating the same resolution is also idempotent.

A successful command receipt references its original draft and accepted server
revision. A current authorized projection at that revision or later can mark it
observed. A missing/incomplete projection cannot prove deletion or acceptance.
The newer draft is never cleared or described as sent by an older receipt.
The renderer decides what text to display from these independent facts and
does not revert an accepted overlay merely because upload completed.

## 3. Templates: independent create-only authoring consumer

```ts
type TemplateDraft = { readonly name: string; readonly revision: number };
type TemplateReason =
  | { readonly code: "templates.stale-draft"; readonly currentRevision: number }
  | { readonly code: "templates.invalid-name" }
  | { readonly code: "templates.draft-missing" }
  | { readonly code: "templates.pending-creation" }
  | { readonly code: "templates.capacity" }
  | { readonly code: "templates.storage-unavailable" }
  | { readonly code: "templates.scope-closed" };
type TemplateCreationState = "pending-or-unknown" | "created" | "denied";
type TemplateCreation = {
  readonly requestId: string;
  readonly draftRevision: number;
  readonly state: TemplateCreationState;
};
type TemplateRead =
  | {
    readonly kind: "available";
    readonly draft: TemplateDraft | null;
    readonly creation: TemplateCreation | null;
  }
  | { readonly kind: "unavailable"; readonly reason: TemplateReason };
type TemplateSave =
  | { readonly kind: "saved"; readonly draft: TemplateDraft }
  | { readonly kind: "refused"; readonly reason: TemplateReason };
type TemplateAdmission =
  | { readonly kind: "admitted"; readonly requestId: string; readonly repeated: boolean }
  | { readonly kind: "refused"; readonly reason: TemplateReason };
type TemplateCreationRead =
  | { readonly kind: "known"; readonly state: TemplateCreationState }
  | { readonly kind: "unknown" }
  | { readonly kind: "unavailable"; readonly reason: TemplateReason };
interface TemplateAuthoring {
  readonly readDraft: () => Promise<TemplateRead>;
  readonly saveName: (name: string, expectedRevision: number) => Promise<TemplateSave>;
  readonly createFromDraft: (revision: number) => Promise<TemplateAdmission>;
  readonly readCreation: (requestId: string) => Promise<TemplateCreationRead>;
  readonly close: () => Promise<void>;
}
```

Template owns its name/creation rules and SQLite receiver/receipt transaction.
Its construction and public SDK usage remain independent of Notes. It does not
implement a meaningless rename/conflict method to satisfy a common interface.
Read/storage/scope refusals and validation are its own typed outcomes; no thrown
sentence is a UI protocol. This create-only reference holds one mutable draft,
a maximum 256-code-unit name and eight retained/admitted creations; excess
admission refuses without losing the draft. It does not promise an unbounded
creation history or production retention policy.

`readDraft` returns the current draft and the latest retained creation in one
local read snapshot. After reopening D2, the caller can discover the request
identity and pending or terminal result of D1 without keeping it in memory or
reading SQL. The creation is drawn from existing bounded admission/receipt
custody, not a second queue or an unbounded history API.

## 4. Scope/access and lifetime

Construction captures a fixed principal, Target and data scope. Operations do
not accept a new scope argument. A feature borrows its durable store; its close
seals admission, stops its observation and waits for its tracked operations.
Notes tracks local writes and explicit original-outcome lookups; a lookup may
still be waiting on the owner transport. This reference does not promise bounded
close latency or physical cancellation of an unresponsive transport. It does
not wait for the durable upload queue to drain. Failed observation disposers
remain owned and sealed until an explicit close retry succeeds; successful
disposers are not repeated. The owning Host separately disconnects the uploader
and closes its acquired store after its dependent cleanup completes. An uncertain
network result is retained, never equated to cancellation.

If browser opening fails after acquiring a native database and its cleanup also
rejects, the Host retains that database in a sealed state. Both `open` and
`openCached` refuse to open a scope while cleanup is outstanding. Explicit `close`
retries only the remaining cleanup; successful steps are not repeated, and a new
scope cannot open until the old native database closes successfully. A failed
opening is not permission to forget an acquired resource. Opening and cleanup
failures are both retained; failed fresh establishment does not regain its
consumed creation provenance.

An explicit owner access port returns allowed with a known expiry or denied,
and notifies the feature when that decision changes. Notes normalizes known
expiry and denial to `notes.access-expired`; the browser Host separately reports
a known receiver 401/403 as `browser.access-denied`. The access port does not
carry an additional denial reason. The cooperative reference Host evaluates
the system clock and known revoke events;
only the time boundary is controlled in expiry tests. Read, watch, write and
export check the current decision; watch publishes an unavailable snapshot on
expiry and late callbacks after close are fenced. Refresh preserves the captured
identity; switching identity constructs a different Host/store.

```ts
/** The Host owns the fixed scope, clock and finite expiry notification. */
interface NotesAccess {
  readonly current: () => { readonly kind: "allowed"; readonly expiresAt: number }
    | { readonly kind: "denied" };
  readonly subscribe: (changed: () => void) => () => void;
}
```

The Host owns the finite expiry notification and clock source, the feature
rechecks it at entry and after asynchronous reads. The fully local independent
template profile has its own local principal and no remote access lease.

This does not physically erase text already shown or defend against a malicious
Host/device owner. The receiver independently reauthorizes each remote attempt.
Unknown remote revocation while offline follows the explicit cached-access
horizon, not an impossible instantaneous notification.

## 5. First falsifying cases and UX

- Save D1, admit D1 with a lost local response, save D2, repeat admission D1,
  settle D1 after lost server ACK, reopen: one command identity/effect and D2
  still visible and durable.
- Old autosave cannot overwrite D2; a storage-rejected write is never saved.
- One blocked future-version head is explainable and retained; current-authorized
  read/export/close still works, with no blind retry/new identity action.
- Scope expiry suppresses protected watch/export; a late callback cannot reveal
  old data after switching accounts. Remote revoke is enforced on reconnect.
- V1 draft records survive the supported V2 additive annotation change. V2 can
  read V1; an unsupported future reader/record refuses authoring and preserves
  recoverable text. App version, storage schema and command version stay separate.

The small reference UI uses these same contracts: explicit locally saved state,
visible pending/unknown status, continue-editing, inspect conflict, intentional
resolution and readable export. It never shows remote success from local save,
or empty data from a storage exception. More controls are added only for a
qualified action. A compiled quickstart demonstrates ordinary and GM composition
without copying the library's settlement algorithm into either owner.
