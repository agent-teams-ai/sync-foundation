# Agent instructions for the exported Notes app

Start with `README.md`, the canonical executable walkthrough included with this
export. Read `package.json` and the frozen lock for the exact runtime, tools and
public SDK artifact. Work in this consumer; it does not require the SDK workspace,
private contract package, internal credentials or organization admission commands.

## Run and verify

Follow the README's install, `setup:local`, typecheck, build, service and foreground
start route. Stop the app with Ctrl-C/SIGTERM, then use `services:down` when needed.
These are the actual consumer scripts; do not substitute SDK-maintainer checks or
import source from another checkout to make a missing dependency work.
Exercise changes through the ordinary UI and authority. A successful compile or
package install is not proof of offline persistence, reconnect or cleanup.

## Source owners

| Change | Owner in this directory |
| --- | --- |
| Startup, HTTP/static/PG lifetime | `reference-app.ts`, `reference-app.cli.ts` |
| Command/schema and public SDK options | `notes.ts`, `notes-command.contracts.ts` |
| Draft/admission/read/watch behavior | `notes-client.ts` and its feature-owned modules |
| Authority and atomic effect/receipt | `authority.ts`, `authority-receipts.ts` |
| Browser storage/scope and rendering | `browser.ts`, `browser-store.ts`, `browser-ui.ts` |
| Offline shell/worker/WASM build | `browser-shell.ts`, `browser-build.ts`, `browser.html` |

Keep application/feature behavior separate from Host resource acquisition and
transport adapters. Import only declared public Sync SDK entries. There is no
public `createNotesClient`, `SyncClient` or generic server exported by that SDK.
Do not import SDK `src`/`dist`, private `@agent-teams/sync-contracts`, or a test harness.
For new finite external commands, use the existing node-or-bun-backed tooling;
the foreground app owns its servers/pool and is not a finite captured command.

## Data and failure invariants

Keep original request identity and payload through retries and unknown outcomes.
Persist the terminal receipt before native queue completion. Preserve a newer
draft independently; an empty queue does not prove an observed owner revision.
Never replace a failed read with an empty successful view or a timeout with a
business rejection. Retain failed cleanup ownership and preserve borrowed stores.
Keep one uploader per database. This example uses one allowlisted command table;
two table-specific uploaders are not a mixed-feature queue implementation.

Preserve `.local` configuration, its matching PostgreSQL volume and browser
profile/origin. Setup is idempotent; ordinary stop keeps data. Do not delete or
regenerate these as error recovery. Sessions are local ephemeral inputs and do
not belong in commits or evidence. The default profile assumes a stable owner. The optional fixed-version
multi-tab profile shares one native FIFO and has its own local store. If an
owner was restored from backup, follow README's explicit recovery-only route
on a separate database bound to the original Target. It never activates
admission or uses the old replication service. Unknown originals remain held;
matching positive receipts may be completed through the same settlement.
Never substitute normal startup for a restore or infer fresh custody from
missing metadata. These are disposable demo profiles, not production Identity
or native app packaging.

## Maintenance and upgrades

Inspect actual public exports, peer ranges, release/candidate identity and the
existing pins before an update. Keep exact dependencies and the native lock;
review new locks instead of bypassing frozen installation. Verify changed-feature
behavior using retained data as well as a fresh app. SDK updates, saved-schema
migrations and production adoption have different owners. Edit this exported app
as its consumer; maintainers regenerate exports from the canonical source rather
than maintaining a second starter implementation.
