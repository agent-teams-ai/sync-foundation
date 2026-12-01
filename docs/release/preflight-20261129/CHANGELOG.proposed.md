# Changelog proposal

## 0.1.0 — proposed first public release, not published

The candidate public coordinate is `sync-foundation@0.1.0`. Release date,
license, final source revision, archive digest and publication are intentionally
not asserted by these draft notes.

### Public API

- Portable `settleUpload` with owner-defined `CommandUpload` and `PendingUpload`
  ports. The order is submission, durable receipt persistence, then completion
  of the existing queue item.
- Optional PowerSync uploader and connector factories. The first profile admits
  one allowlisted PUT/insert with a payload per native transaction.
- Optional Get Modular composition through `createPowerSyncGroup` and the
  revision-1 `PowerSyncConnectorContract`.
- A shared `UnsupportedCommandTransactionError` identity across adapter entries.
  Its code is `sync.command-upload.unsupported-transaction`; reasons are
  `cardinality`, `table`, `operation` and `missing-payload`. Refusal leaves the
  original transaction pending without invoking the owner or completing it.
- Separate compiled ESM and declaration entries. Portable use has no PowerSync
  or Get Modular dependency. No CommonJS or additional-platform qualification is
  claimed.

### Qualified integration baseline

Private source `2c20ef502bd2fd8685700581b9e854171b80718d` passed the real
Node/SQLite, independent owner, installed package, PostgreSQL/PowerSync and
Chromium journeys in [run 46251959296](https://github.com/agent-teams-ai/sync-foundation/actions/runs/46251959296).
Those journeys cover durable draft authoring, replay identity, retained newer
drafts, receipt/projection distinction, actual storage refusal, access fencing,
whole-process offline reopen and the supported shell update. Final publication
must reference fresh evidence for its own final archive.

### Ownership and limits

- The application owns command schemas, current authorization, receipts,
  business outcomes and durable store lifetime. PowerSync owns its upload queue.
- The SDK does not export the Notes/Template reference authoring factories,
  their draft limits, a UI framework, an identity provider, a service worker,
  schema migration engine, CRDT or a second database/retry queue.
- First installation of the reference browser shell requires network. The
  qualified offline restart applies to that installed origin/profile.
- Production product adoption, independent restore/retention qualification,
  additional native/mobile targets and operational rollout remain separate.
- Use a reviewed license and public source origin before publication; this
  changelog does not license or disclose the currently private project.
