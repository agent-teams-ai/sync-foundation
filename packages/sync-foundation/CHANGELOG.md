# @agent-teams/sync-foundation

## 0.2.0

### Minor Changes

- Add the engine-neutral `./contracts` type entry and retain the existing root, PowerSync and Get Modular entries. Embed the portable declaration closure in the SDK; no private package is needed at runtime.
- Qualify independent npm and pnpm installs and the direct PostgreSQL reference, including explicit owner Host reopen, listener loss and lease expiry. Reference adapters are not new public SDK runtime exports.
- Retain the submitted command value across asynchronous settlement and preserve the original options receiver for PowerSync submission and credential methods.

## 0.1.0

### Minor Changes

- Introduce portable command settlement with owner-managed receipts and optional PowerSync and Get Modular adapters. The PowerSync adapter admits one allowlisted insert per transaction and preserves the pending transaction on refusal.
- Ship ESM and TypeScript declarations under the root, `powersync`, and `get-modular` exports. The portable entry has no required PowerSync or Get Modular dependency.
- Qualify independent installed hosts, native offline recovery, PostgreSQL/PowerSync, and Chromium offline restart. Production deployment and additional platform support remain separate qualifications.
