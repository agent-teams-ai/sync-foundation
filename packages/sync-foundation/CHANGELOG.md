# @agent-teams/sync-foundation

## 0.1.0

### Minor Changes

- Introduce portable command settlement with owner-managed receipts and optional PowerSync and Get Modular adapters. The PowerSync adapter admits one allowlisted insert per transaction and preserves the pending transaction on refusal.
- Ship ESM and TypeScript declarations under the root, `powersync`, and `get-modular` exports. The portable entry has no required PowerSync or Get Modular dependency.
- Qualify independent installed hosts, native offline recovery, PostgreSQL/PowerSync, and Chromium offline restart. Production deployment and additional platform support remain separate qualifications.
