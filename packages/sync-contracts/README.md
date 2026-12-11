# Sync contracts

Independently installable portable TypeScript contracts for owner-defined command
submission, durable receipt persistence and pending-upload acknowledgement.
This private candidate has no runtime, optional engine, framework or Foundation
dependencies. The implementation lives in `@agent-teams/sync-foundation`.

```ts
import type { CommandUpload, PendingUpload } from "@agent-teams/sync-contracts";
```

The owner defines the command and receipt types. It retains request identity,
authorization, atomic command/receipt semantics and unknown-outcome recovery.
The contract defines no retry queue, network protocol, storage engine or service.

Use the owning repository's `pnpm sdk:check` and `pnpm sdk:pack` routes. The
packed qualification installs this archive alone and compiles a real consumer;
the runtime implementation and optional adapters must remain absent.
SDK publication is tracked in [Sync Foundation issue #2](https://github.com/agent-teams-ai/sync-foundation/issues/2).
This archive remains a private qualification input. Independent public contract
distribution needs its own owner decision and release qualification; see the
[D10 distribution boundary](../../docs/plans/standalone-process-qualification-plan.md#contract-distribution-reconciliation).
