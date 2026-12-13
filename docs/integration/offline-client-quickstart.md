# Run the standalone Notes frontend and backend

This is the canonical first-app walkthrough. The export includes this guide as
its README and the same maintained Notes runtime used by qualification. The
application installs the public SDK archive and runs outside the SDK workspace.
See [D12](../plans/standalone-developer-experience-plan.md) and
[qualification](qualification.md) for exact execution evidence; documented
commands alone are not a passing result.

If you already unpacked a qualified `notes-example.tgz`, start at
[installation](#2-install-configure-and-build) in that directory. Its
`example-manifest.json` identifies the source, public SDK archive, lock and
exported inputs. Use the matching first-app artifact/digest from the delivery
record. The historical D11 baseline does not contain D12's export command.

The example provides a browser UI, durable local drafts and a PowerSync queue,
a PostgreSQL command/receipt owner and a local HTTP authority. Its profile is
ordinary full-stream delivery against a stable owner. It does not implement
bounded receipt retention, database-restore continuity, production Identity
or a mixed-feature UI. Explicit shared-tab and held recovery-only profiles are described below. The stronger
[retention/recovery reference](offline-client-contracts.md#advanced-reference-original-outcome-recovery)
remains separate.

## 1. Prepare an independent consumer

Use the exact Node and pnpm versions in `package.json`
([source manifest](../../package.json)).
You also need Docker with Compose and a Chromium browser with persistent site
storage. Installation, container-image downloads and the first browser visit need
network access. Offline startup applies after the shell, worker and WASM are
installed; disabling WAN alone does not disconnect a localhost owner.

For a new source checkout, select a revision whose first-app qualification
and artifacts are recorded by the owning delivery. Run from that checkout:

<!-- notes-example:source -->

```sh
pnpm install --frozen-lockfile
pnpm example:prepare /absolute/new/path
```

<!-- /notes-example:source -->

Choose a new absolute destination outside the checkout. Export refuses an
existing destination. It supplies the audited application source closure, exact
public SDK archive, native lock and required dependency patches. It does not
install the private contracts archive or use workspace/source aliases.
The exported example deliberately uses the exact source-bound SDK archive.
The independently verified 0.3.0 package is also published for ordinary SDK
consumers; see the [release record](qualification.md#released-030-and-exact-main-qualification-2026-12-13).
Do not replace the export's archive or frozen lock implicitly.

## 2. Install, configure and build

Run inside the exported directory:

<!-- notes-example:prepare -->

```sh
cd /absolute/new/path
pnpm install --frozen-lockfile
pnpm setup:local
pnpm typecheck
pnpm build
pnpm services:up
```

<!-- /notes-example:prepare -->

The default ports are browser/HTTP **4174**, PostgreSQL **55433** and PowerSync
**8081**. On the first `setup:local`, optional `--port`, `--postgres-port` and
`--powersync-port` flags select unused ports. Repeated setup reuses its existing
configuration; conflicting flags refuse instead of silently moving an existing
scope. Keep the browser origin stable when reopening retained work.

Setup creates `.local/reference-app.json` with a unique local project/Target,
ports and signing key. Keep it with its named PostgreSQL volume: ordinary build,
start and stop preserve both. A missing or incompatible configuration over
existing owner data is not permission to create a replacement authority. Local
configuration and runtime session files are not distributable SDK artifacts.

## 3. Start and use the app

<!-- notes-example:start -->

```sh
pnpm start
```

<!-- /notes-example:start -->

This foreground process owns the HTTP authority, browser serving and PostgreSQL
pool. It prints the loopback URL, current demo sessions and seeded note identity.
The normal seed is idempotent; restarting must not overwrite an existing edit.
Keep this terminal open while using the app.

1. Open the printed URL in a persistent browser profile. Wait for the app's
   offline-resource preparation to finish.
2. Select **Owner**, enter its printed **Test session**, and choose **Open online**.
3. Enter the printed **Note ID** and choose **Open note**. Use **Connect / refresh**
   to load the owner's current projection, then wait until its title is visible.
4. Edit the title and choose **Save locally**. The saved-on-device fact is
   separate from sending. Choose **Send saved draft** when you want to admit it.

Demo sessions belong to this local reference authority. A backend restart
invalidates them; use the newly printed session with **Connect / refresh**.
The browser retains only its scoped finite access lease, not the bearer. If that
lease expires, reconnect with current access before protected local operations.

## 4. Exercise offline work and reopen

With the initial note loaded, set the browser's network mode to **Offline**.
Edit the title, choose **Save locally**, then **Send saved draft**. The native
queue retains the original command while its owner is unreachable. A later
edit can be saved as a separate newer draft without changing that queued payload.

Close the whole browser process. Reopen the same persistent profile, enable
Offline before navigating to the same URL, and inspect the saved draft and
pending submission. Do not use an incognito/new profile or clear site data for
this step. The supported browser journey performs this actual process restart;
a page refresh or **Pause connection** alone is a weaker observation.

Restore browser networking, enter the current printed session if needed, and
choose **Connect / refresh**. The submission first receives an owner receipt;
its updated authorized projection is a separate observable fact. Keep the
newer draft intact. The expected result is the original request's one owner
effect, its terminal receipt and the corresponding observed title.

| Visible fact | Meaning |
| --- | --- |
| Saved on this device | The draft revision is durable locally; it has not necessarily been sent. |
| Pending or outcome unknown | Keep the original request and payload. A timeout is not a business rejection. |
| Accepted, not yet observed | The owner receipt exists; the local projection has not confirmed that revision. |
| Accepted and observed | The authorized view contains the accepted revision; a newer draft can still be unsent. |
| Conflict or access refusal | Preserve local work and use the displayed explicit action; do not discard the queue or mint a replacement retry identity. |

Detailed feature contracts and recovery limits live in
[offline client contracts](offline-client-contracts.md), not in another starter API.

## 5. Stop and restart without deleting data

Press **Ctrl-C** in the foreground app terminal; SIGTERM uses the same cleanup.
Then, from the exported directory:

<!-- notes-example:stop-services -->

```sh
pnpm services:down
```

<!-- /notes-example:stop-services -->

Service stop preserves the named PostgreSQL volume. Start it again with
`pnpm services:up`, then `pnpm start`; use the new session and the same browser
profile/origin. The seed must retain the edited owner row, and the browser keeps
its own saved work. An error is not an instruction to delete `.local`, a volume,
a database or site storage. Failed cleanup must remain visible and owned.

### Recover against a restored owner without guessing continuity

A normal restart is not restoration. For the disposable example, stop the old
foreground app and all browser views before switching to recovery. The
operator restores a known backup into a **separate, empty destination database**
named `reference_restore_` followed by 32 lowercase hex digits, using the
existing PostgreSQL engine tools and the original Target configuration. Never
overwrite or delete the original database, a browser profile, or `.local`.
Preserve the original backup and its identity. The app intentionally does not
perform the backup selection, restore, or replacement of an authority.

For the held mode, keep the old replication service stopped:

```sh
pnpm services:up --recovery-only
pnpm build --recovery-only
pnpm start --recovery-only --restored-database reference_restore_0123456789abcdef0123456789abcdef
```

Use the actual separately restored database name, not the example literal.
Startup requires its existing original Target and both seeded demo resource
identities. It durably seals that database for recovery-only; it neither
re-seeds the restored owner nor establishes a new admission window.
Ordinary start selects the original stable-owner database, not the restored
copy. Do not switch modes to bypass a hold.

Reopen the same original single-tab browser profile and origin; apply the
prompted app update (**Check for update**, then **Apply update**) without
clearing site data. Use the newly printed current demo session and
**Connect / refresh**. Cached projection is explicitly marked unconfirmed.
Save or export newer drafts, and use **Check original result**. A matching
retained positive receipt may be completed with **Resume original** without
resending its mutation. If the receipt is absent, original work stays held:
no new command identity, no blind replay, no restored replication claim.
This profile uses the original single-tab store; converting the separate
shared-tab store or replacing a real production owner is not supported here.

## 6. Change a feature or maintain the example

The [consumer integration checklist](consumer-readiness.md#feature-and-backend-integration-checklist)
owns the backend/feature wiring steps. The source map is:

| Responsibility | Maintained source |
| --- | --- |
| Public settlement and optional adapters | [SDK public entries](../../packages/sync-foundation/README.md#public-entries); import these, not SDK internals |
| Ordinary application lifecycle and launch | [Reference composition](../../fixtures/powersync-node/reference-app.ts) and [CLI](../../fixtures/powersync-node/reference-app.cli.ts) |
| Command/schema/upload mapping | [Notes adapter](../../fixtures/powersync-node/notes.ts) and [command contract](../../fixtures/powersync-node/notes-command.contracts.ts) |
| Durable draft and feature behavior | [Notes client](../../fixtures/powersync-node/notes-client.ts) and its feature-owned modules |
| HTTP authority and transaction/receipt | [Authority](../../fixtures/powersync-node/authority.ts) and [receipt adapter](../../fixtures/powersync-node/authority-receipts.ts) |
| Browser resources, UI and offline assets | [Browser Host](../../fixtures/powersync-node/browser.ts), [UI](../../fixtures/powersync-node/browser-ui.ts) and [build](../../fixtures/powersync-node/browser-build.ts) |

The exported app owns those domain/Host files. They are not public SDK factories.
The SDK orders submission, receipt persistence and native completion; PowerSync
owns the single native retry queue. PostgreSQL, client SQLite and the browser
shell keep their distinct owners. New ordinary product persistence follows the
[organization backend standard](https://github.com/agent-teams-ai/.github/blob/196356a0f1f1d7fddcede5afcbb9d6fa4ee2c7c8/docs/backend-stack.md);
this disposable SQL reference is not an adopted production backend stack.

Repository maintainers edit the existing runtime source, this guide and its
ordinary-entrypoint qualification together. Exported source/README are derived
artifacts; do not maintain a second copy in the repository. Consumer agents start
with the exported `AGENTS.md`, which maps these same owners and local commands.

### Optional shared-tab profile

Close all open views and stop the foreground application before changing its
build profile. To run two same-origin Chromium tabs against one persistent
client store, use the same setup and services commands, but replace build and
start with:

```sh
pnpm build --multi-tab
pnpm start --multi-tab
```

Start refuses a build made for another Target or profile. Both tabs must use
the same browser profile, origin, Target and demo actor; each connecting tab
needs the current session. SharedWorker and Web Locks are required. The two
views share the saved draft and native upload queue; a stale draft save is
refused. Closing one tab does not delete the queue. Explicit pause or credential
refresh can pause the shared connection. The shared profile has a separate
local database from the default single-tab profile: no implicit import or
discard of earlier work. Do not run different build profiles or schema
versions concurrently. This is a cooperative demo access profile, not
production multi-user Identity. See the exact installed browser and normal
CLI/UI journeys before claiming support.

For upgrades, review the exact SDK version/archive, public API, optional peers,
lock change and app-owned saved-schema/receipt compatibility. Keep an existing
draft/queue/owner store through the changed-feature journey; a clean database
cannot prove an upgrade. Preserve source, SDK, lock and exported-file identities
with its execution result. Publishing a newer npm version and adopting a real
product remain separate actions.

## 7. Supported scope and evidence

The supported first-app tuple is the exact Node, Linux service and Chromium
profile recorded by qualification. Other operating systems, mobile,
mixed-feature UI and arbitrary saved-schema migrations require their own
evidence. The routed connector qualifies a single FIFO across explicitly
allowlisted feature owners, with one insert per transaction. A second
independent uploader is not multi-feature composition.

Notes bounds live drafts and native pending commands to eight each, with
256-UTF-16-unit titles. Retained settled admission/receipt history is not bounded
by those limits. Production retention/compaction, identity policy and operational packaging are
not supplied by this example. The explicit held recovery-only route reconciles
known receipts; it does not prove continuity or enable fresh admission after
restore. A changed or restored owner must not be treated as a proven safe
replay target.

D12 records automated export/install/build/start and first-browser-outcome
observations separately from the earlier portable SDK install measurement.
Cache, image, network and toolchain conditions accompany those observations;
neither is a human onboarding benchmark or an application latency guarantee.
The [qualification record](qualification.md) and owning PR provide exact results
and limits for the source/artifacts you are using.
