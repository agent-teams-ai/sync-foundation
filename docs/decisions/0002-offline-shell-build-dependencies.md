# ADR-0002: Offline shell build dependencies

Status: selected for the reference browser profile, 2026-11-29.
Source compatibility review is complete; executed acceptance uses the exact
reviewed lock and the [qualification gate](../integration/qualification.md).
This decision does not record an unexecuted browser or security PASS.

## Context

An installed offline application must reopen its shell, database worker and
SQLite WASM before PowerSync can read its durable store. The
[client plan](../plans/offline-client-contracts-plan.md) selects the existing
Vite build and an upstream precache implementation. Workbox owns cache behavior;
PowerSync remains the only command upload/retry owner.

The stable selected build roots are `vite-plugin-pwa@2.0.0` and
`workbox-build@7.4.1`; manifests and the frozen lock remain authoritative.
The [published Workbox source](https://github.com/GoogleChrome/workbox/blob/v7.4.1/packages/workbox-build/package.json)
requires `glob:^11.0.1`. Its resolved glob 11.1.0 and minimatch 10.2.6 match
current reviewed advisories
[GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) and
[GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).
The latter's current range starts at minimatch 7; unrelated older majors must
not be replaced just because an obsolete report listed a broader range.
The earlier [deepmerge report](https://github.com/advisories/GHSA-gcqx-w48m-w2h4)
was withdrawn on 2026-11-16 and is not an active finding.

## Decision and compatibility boundary

Use the exact scoped override `workbox-build@7.4.1>glob: 14.0.6`.
The official npm `/glob/latest` observation on 2026-11-29 confirmed 14.0.6;
its [stable release](https://github.com/isaacs/node-glob/releases/tag/v14.0.6)
also fixes the later ignore-pattern expansion issue. Resolve the closure with
ordinary pnpm and retain its exact integrity hashes. No wildcard override,
audit suppression, trust exception or replacement cache engine is introduced.

Workbox's [actual call](https://github.com/GoogleChrome/workbox/blob/v7.4.1/packages/workbox-build/src/lib/get-file-details.ts)
is `globSync(pattern, { cwd, follow, ignore })`. Glob 14.0.6 retains the named
[CJS/ESM exports and string-array overload](https://github.com/isaacs/node-glob/blob/v14.0.6/src/index.ts),
these [options](https://github.com/isaacs/node-glob/blob/v14.0.6/src/glob.ts)
and a [Node engine range](https://github.com/isaacs/node-glob/blob/v14.0.6/package.json)
that includes the repository's Node 26.11.1.
Its minimatch range admits the already selected fixed 11.x line.

This is a major-version compatibility decision for this consumer. The
[changelog](https://github.com/isaacs/node-glob/blob/v14.0.6/changelog.md)
changes some nested-pattern, leading-slash ignore and Windows path semantics.
The reference build uses the bounded relative pattern
`**/*.{html,js,css,wasm}`, no custom ignore patterns and ordinary emitted files.
Its final manifest must contain every required emitted HTML/JS/CSS/WASM asset
except the service worker itself, within the existing finite budgets.

The stable Workbox manifest also declares
`@trickfilm400/rollup-plugin-off-main-thread:^3.0.0-pre1`.
The lock retains that upstream prerelease build helper explicitly; it is not a
stable release, a newly selected project-wide prerelease channel, or a provenance
claim. This reviewed dependency record covers its inherited build-only use;
the normal package provenance/security checks still apply without exceptions.

## Acceptance and removal

Require the unchanged frozen install, strict compilation, typed lint and
Foundation security gates, actual generated-manifest completeness, both built
application identities, whole-process offline reopen and supported v1-to-v2
update through the exact packed SDK. A source/API comparison alone is insufficient.
Any remaining audit finding requires a supported repair and fresh qualification.

Remove this one override when a released Workbox build dependency range selects
a fixed eligible glob normally and the resulting frozen closure and the same
native/browser journeys pass. Revisit the inherited prerelease helper when the
upstream stable package changes it. Keep unrelated dependencies and the selected
Stack unchanged; no product rollout or public package release is admitted here.
