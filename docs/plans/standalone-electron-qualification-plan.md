# D17b — native Electron reference, standalone only

This successor starts from the exact D13–D16 branch, independent of the
Identity qualification. No production repository changes, SDK runtime
dependencies, new queue or reimplementation of the Notes feature.

## Scope and evidence

- Reuse the organization-selected Electron 44.10.1. Pin the npm declaration
  dependency and native graph; do not run a second installer. Download the
  official Linux x64 release ZIP and verify its immutable SHA-256 before use.
- The native application is a minimal strict TypeScript Host assembled under
  resources/app in the official distribution, with no dev app argument.
  The runtime must report app.isPackaged and the actual Electron version.
  Its one persistent profile is bound to the original loopback origin;
  renderer sandbox, context isolation and absent Node integration are required.
  No general IPC surface, custom protocol, alternative data model or uploader.
- Install the exact exported standalone archive outside the workspace, compare
  its SDK bytes and source-bound manifest, use its normal service and build
  commands and actual Notes UI. A network-disabled renderer must retain the
  pending original and newer draft across complete native app exit/reopen.
  Resume the same original on reconnect; one real PostgreSQL effect/receipt,
  no duplicate bytes, two native exits, unchanged consumer lock.
- Preserve every existing source, installed, Chromium, no-WAN and release gate.
  Playwright owns the native app test lifecycle; finite commands continue to
  use existing workflow/Node tooling. No special production privileges.

This first native packaged profile is **Linux x64**. Windows/macOS portable
Node/SQLite qualification is a different result. Native desktop packaging on
those targets, Android/iOS native runtime and production distribution signing
require separate real platform evidence. This is not an installer or
production rollout. A positive CI run and exact artifact review are required
before advertising the profile.

Initial sizing: ~300 fixture/test LOC + pinned lock/workflow, complexity 8/10,
reliability target 9/10, confidence 6/10 before actual installed-runtime CI.

The diagnostic run at `e499a4a` refused to start before application code because Chromium required the verified release ZIP’s `chrome-sandbox` helper to be owned by root with mode 4755. The Linux hosted qualification configures only that exact helper on the disposable runner and removes its setuid mode during unconditional cleanup. No `--no-sandbox`, AppArmor relaxation, or global kernel change is permitted. The existing renderer process assertions remain mandatory.
