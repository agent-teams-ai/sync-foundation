# D12 — standalone developer and agent experience

Owner request (2026-12-11): make Sync Foundation convenient to use, maintain and
integrate later; prepare structured examples and instructions that agents can
execute. This extends the [D11 delivery](https://github.com/agent-teams-ai/sync-foundation/pull/23#issuecomment-7626396038)
at `b573e072e989b25713e0200ce698c70b60406467`. Its passing installed qualification
does not yet provide an ordinary independently runnable frontend/backend app.

## Accepted result and ownership

One maintained Notes reference implementation, one ordinary launch path, one
canonical first-app guide. Export the audited runtime source closure and the
exact public SDK archive into a fresh directory outside the repository. That
directory must install from its frozen native lock, typecheck, build, start and
stop without workspace links, private contracts, copied test harnesses or an
undocumented checkout. Run the browser journey against those same entrypoints.

The first-app profile is the existing stable full-stream command/receipt
profile: local draft, native durable command queue, cold browser reopen and
eventual observed server state. It does not claim bounded receipt retention,
database-restore continuity, multi-tab support or production identity. Never
infer fresh retention custody from missing metadata. The separate qualified
retention/recovery profile and its explicit creator provenance remain intact.
This is a single-feature example: the native uploader admits one insert in one
allowlisted command table per transaction. Two table-specific uploaders over one
FIFO are not a qualified multi-feature routing strategy.

Keep SDK settlement/adapters portable. Notes schema, validation, session policy,
HTTP authority, UI, seed data and PostgreSQL storage remain reference app/Host
responsibilities. Reuse the existing disposable SQL fixture admission; this is
not a production raw-driver persistence template. New product persistence uses
the organization's MikroORM rule. No real product changes, new generic client,
second retry queue, new package/framework, public Notes export or npm publication.

Current central source reviewed: `.github` main
`196356a0f1f1d7fddcede5afcbb9d6fa4ee2c7c8`. Apply its universal SDK understandable
consumer journey, FMS/CMS, strict Stack and development-only Foundation rules.
Existing qualified native pins remain authoritative; do not introduce a second
hand-maintained dependency version catalog.

## Work and acceptance

| Work | Required observable result | Estimated changed LOC | Complexity / reliability target / confidence (1–10) |
| --- | --- | ---: | --- |
| Ordinary reference app | In-process HTTP/PG/static composition; idempotent normal seed, printed loopback URL/session/note identity, configurable stable browser port, signal cleanup. No implicit lost-ack injection on normal launch. | 160–280 | 5 / 9 / 8 |
| Independent export | Explicit runtime source closure, SDK archive only, exact existing registry graph and dependency patches, standalone manifest/lock, normal install/typecheck/build/services/start/stop commands. Reject an existing destination instead of overwriting user data. | 200–350 | 6 / 9 / 8 |
| Real first-app qualification | Execute documented export/install/build/start, enter through normal UI, edit/send offline, terminate the browser, reopen offline, reconnect with current session and observe the same committed title; stop/restart the normal Host and retain server data. | 150–250 | 6 / 9 / 8 |
| Canonical documentation | Public API versus reference ownership, runnable walkthrough, agent file map and backend/feature integration checklist, precise limits, upgrade and validation path. Remove nonexistent illustrative API from onboarding. | 180–300 | 4 / 9 / 9 |

Ranges include meaningful checks, not a test per implementation detail. Record
actual changed LOC after implementation; source copying at export is a derived
artifact, not a second maintained implementation. Keep all maintained TypeScript
under the existing strict compiler and source/quality coverage authorities.

## Process and data lifecycle

- `node-or-bun` owns finite maintained external commands (native install/build,
  Docker service commands and bounded qualification), with the explicit Node
  adapter. Read its actual process contract; do not create another generic runner.
- The normal foreground application owns its HTTP servers and PG pool in-process.
  The finite-capture executor is not a daemon supervisor. SIGINT/SIGTERM stop the
  app through the same cleanup, including failed startup; any specialized test
  lifecycle must state its owner and evidence.
- Service start/stop uses a stable per-example Docker Compose project and the
  qualified image digests. Persist its unique Target and refuse a mismatched
  existing database. Separate exported examples must not silently share data;
  port collisions refuse startup. Ordinary stop preserves server data. Destructive reset must be
  separately explicit and must not be an automatic error-recovery path.
- App seed is idempotent and cannot overwrite an existing edit. Session/secret
  values are local example inputs, not SDK configuration or shipped evidence.
  Backend restart invalidates ephemeral sessions and tells the developer how to
  refresh; offline cached access retains its explicit finite lease.
- The staged app retains the selected native patches and lock identities. An
  isolated installed source must resolve its SDK inside that installation and
  call only public exports; no private workspace contract archive is installed.

## Review and evidence

1. Review this plan from independent architecture/ownership, process/E2E and
   documentation/agent perspectives. Incorporate findings before implementation.
2. Review implementation for a single runtime owner, default fault injection,
   startup/close errors, configuration and existing-data preservation. Check the
   guide's exact commands against actual scripts and a fresh consumer directory.
3. Run strict/static/native checks and the full hosted PostgreSQL/PowerSync,
   Chromium, installed package and isolated no-WAN routes. Add the new documented
   consumer journey to the complete gate without weakening existing checks.
4. Retain source/archive/lock/source-closure hashes, actual automation phase
   timings and normal-command exit outcomes. Separate export/install/build/first
   browser outcome timing from human onboarding time; no invented DX benchmark.
5. Use one Draft PR; inspect final-head source/reviews/checks and authorized
   protected merge route. Verify resulting-main qualification and downloaded
   artifacts, then record delivery and current guide/issue links.

Browser qualification must not call private opening helpers, inject a fresh-store
factory or seed the first note from the test. Observation-only test diagnostics
must not substitute for visible save/submit/connect behavior. Existing stronger
fault/restore/recovery journeys remain part of the complete gate.

## Execution record

Three independent planning perspectives reviewed the accepted scope before
implementation: architecture/ownership, finite processes and ordinary service
lifecycle, and documentation/agent onboarding. Incorporated findings: explicit
fault arming; no guessed fresh-store provenance; isolated persistent project and
Target; one command-table owner; consumer-owned strict compiler; idempotent seed;
and actual UI entry instead of hidden test bootstrap.

The canonical walkthrough is `docs/integration/offline-client-quickstart.md`,
materialized as the export's README. Commands: repository `pnpm example:prepare
/absolute/new/path`; consumer `pnpm install --frozen-lockfile`, `pnpm setup:local`,
`pnpm typecheck`, `pnpm build`, `pnpm services:up`, `pnpm start`; Ctrl-C stops the
foreground app, then `pnpm services:down` stops services without deleting the
named database volume. Default ports 55433/8081/4174 avoid the existing fixture.
Initialization exposes `--port`, `--postgres-port` and `--powersync-port`; repeat
initialization cannot silently overwrite existing settings.

The first reviewed checkpoint changed 37 files (+1,679/-324 lines). Its hosted
[run 48830363706](https://github.com/agent-teams-ai/sync-foundation/actions/runs/48830363706)
at `1ecce5f08758022cc054e36f54c8b0ee00d60b42` passed compilation and the separate
installed no-WAN journey but stopped at eight lint findings. Those findings were
corrected without relaxing rules. The new first-app journey was not reached by
that failed run; it is not passing D12 evidence.

The next native run exposed pnpm's optional reachability recalculation after
reducing workspace importers to one consumer. The correction preserves exact
registry package metadata and every dependency/peer edge, allows only the native
snapshot `optional` context flag to change, and records absent/false/true changes
in the example receipt. Frozen installation, compilation and build then passed
in an actual outside-workspace consumer.

[Run 48834339935](https://github.com/agent-teams-ai/sync-foundation/actions/runs/48834339935)
at `20a4c4d763f8303a50c88257349555e2158641d2` reached the new app's successful
cold offline reopen and observed owner commit, then exposed a shutdown defect:
embedded Vite preview handles SIGTERM by exiting its Host with code 143 before
all Host cleanup completes. The correction keeps HTTP lifetime in the existing
Node Host and reuses the authority's exact authenticated request handler, without
a second proxy or command owner. Built assets retain their bytes and MIME types;
dynamic asset reads preserve the existing live v1-to-v2 deployment journey.
The final qualification must still prove native exit zero, completed cleanup,
removed readiness and closed HTTP, followed by retained owner data on restart.
No failure code is relabeled as a successful stop.

[Run 48838475264](https://github.com/agent-teams-ai/sync-foundation/actions/runs/48838475264)
at `663af0517056896f02cea7b20418994bfad2da0d` passed the ordinary browser and live
v1-to-v2 journey, but the bounded-recovery fault did not retain an unknown
outcome after the raw socket reset. Its original queue assertion failed; the
new standalone journey was not reached. The recovery driver now forwards one
unaltered request to the real owner, verifies its actual committed response,
then withholds that response from the browser. Existing queue-byte, one-attempt,
owner-effect and receipt-lookup assertions remain unchanged. This qualifies
explicit reply loss, without claiming a locally observed Chromium retry cause.

The first-app receipt also separates foreground readiness, initial browser/note
readiness and the later offline commit cycle from the aggregate journey. These
are measured automation phases with the recorded prerequisites, not human
onboarding estimates.

## Delivery record

[PR #24](https://github.com/agent-teams-ai/sync-foundation/pull/24) owns corrected
head qualification, exact artifact/input inventory and automation measurements,
review, merge and resulting-main verification. Read its final delivery comment
and completed checks for the actual source-bound result. This plan defines the
acceptance boundary; it does not substitute for executable proof or authorize
publication of the candidate to npm.
