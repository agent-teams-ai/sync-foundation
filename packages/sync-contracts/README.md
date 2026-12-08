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
Publication is separately tracked in Sync Foundation issue #2.
