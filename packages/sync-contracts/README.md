# Sync contracts

Independently installable portable TypeScript contracts for owner-defined command
submission, durable receipt persistence and pending-upload acknowledgement.
The neutral root has no runtime imports. The separate `./get-modular` entry
contains independently authored connector and borrowed Host descriptors and capability types;
the optional PowerSync route type/identity lives in its own non-GM subpath;
it uses explicitly optional GM/PowerSync peers. No implementation or Foundation
is needed. The implementation lives in `@agent-teams/sync-foundation`.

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

For independently authored GM wiring, select the optional contract subpath:
`@agent-teams/sync-contracts/get-modular`. This private archive is qualified
with exact peers independently of SDK implementation. Public SDK consumers use
the equivalent `@agent-teams/sync-foundation/get-modular/contracts` entry.
