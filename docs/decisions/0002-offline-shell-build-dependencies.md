---
id: ADR-0002
type: adr
status: accepted
owner: architecture
summary: Select the reference offline shell build closure and scoped native patches without adding SDK runtime dependencies or replacing the cache owner.
---

# ADR-0002: Offline shell build dependencies

Status: accepted for the reference browser profile (selected 2026-11-29).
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

## Strict build declaration closure

Pin `@vite-pwa/assets-generator@2.0.0` as a fixture development dependency.
The published `vite-plugin-pwa@2.0.0` declarations unconditionally import its
`/api` and `/config` types. The actual
[assets-generator release](https://github.com/vite-pwa/assets-generator/tree/v2.0.0)
provides these exports and requires its real Sharp/unconfig type closure.
The selected PWA configuration leaves `pwaAssets` disabled; installing the peer
does not activate image generation or add an SDK runtime dependency. Resolve
that closure normally, respect native supply-chain policy and audit the actual
lock. A declaration stub would not establish compatibility.

Strict compilation also exposes defects in the published Workbox and asset-peer
declarations. Keep `skipLibCheck: false`, exact optional properties and
the selected Stack compiler. Apply these four exact-version native pnpm patches:

| Patch | Exact correction and evidence |
| --- | --- |
| [workbox-core](../../patches/workbox-core@7.4.1.patch) | Add a module-local `ExtendableEvent extends Event` with `waitUntil(promise: Promise<unknown>): void`. The official [TypeScript 7.0.2 WebWorker declaration](https://github.com/microsoft/TypeScript/blob/v7.0.2/src/lib/webworker.generated.d.ts) defines that standard event structure. No ambient global, constructor, runtime value or service-worker implementation is added. |
| [workbox-expiration](../../patches/workbox-expiration@7.4.1.patch) | Give `cachedResponseWillBeUsed` and `cacheDidUpdate` the non-nullable types of their WorkboxPlugin properties. Both fields are always initialized to async callbacks in [the exact upstream source](https://github.com/GoogleChrome/workbox/blob/v7.4.1/packages/workbox-expiration/src/ExpirationPlugin.ts). Preserve the interface's strict optional-property contract. |
| [sharp-ico](../../patches/sharp-ico@0.1.5.patch) | Remove the unused `BmpData` import from `sharp-bmp`. The [published declaration source](https://github.com/ssnangua/sharp-ico/blob/1a80f4fa221e2c3c817c4710359461416d10ae4b/index.d.ts) never references that import, and the runtime does not import that package. All public types remain; preserve the declaration's CRLF bytes. |
| [unconfig](../../patches/unconfig@7.5.0.patch) | Replace the undeclared `Args[0]` in the optional `force` argument with `boolean`. The [exact release source](https://github.com/antfu-collective/unconfig/blob/04fb7ab57d616db7a89e8a9c3b14d84b91cb74ea/packages/unconfig/src/index.ts), published runtime and `unconfig-core@7.5.0` declaration agree on `force = false`. Preserve the generic result and Quansync call forms. |

The event type is local because the existing build project uses Node and DOM;
merging all WebWorker globals into that project would introduce incompatible
application globals. `Promise<unknown>` keeps the standard promise shape without
an unchecked payload. These patches correct declaration compatibility; they do
not change caching behavior or any runtime file. The callback pattern is also
recorded in [upstream issue 3490](https://github.com/GoogleChrome/workbox/issues/3490),
which is not an upstream endorsement of the local correction.

The published archives were checked against their native-lock SHA-512 values.
Comparing every file before/after official `pnpm patch` preparation found only
the following declaration changes; runtime bytes were identical.

| Published declaration | SHA-256 before | SHA-256 after |
| --- | --- | --- |
| `workbox-core@7.4.1/types.d.ts` | `f0ae1ac99c66a4827469b8942101642ae65971e36db438afe67d4985caa31222` | `36e51b34dd0ee0117df17d82029f3af5e750adee299f63bb37c127998f86b311` |
| `workbox-expiration@7.4.1/ExpirationPlugin.d.ts` | `3199d552cbbbac5a3c6e1499c09acf672ae8c8c8687cf2a3dbfa7c8902cc7054` | `f65e0a22ea9444882f0c8e9090c2eb45fa0e9ab944af9d8e858771f69bb4a524` |
| `sharp-ico@0.1.5/index.d.ts` | `5b1f6e947422533e4b8e79b22641a51fae4a9f600ae5473671b083e1fe0615d5` | `86d1b5056267ae6fa5418b5a8c9947dfbdca62b8d4472540294ac1ada4504fae` |
| `unconfig@7.5.0/dist/index.d.mts` | `12d16afcf774d00ff3af671ce0c64e16bdf56b3e758cbd4c5cbd446a9f27c52f` | `d9a6a493b8bd04b0a71f665d7e22591c42627b33bbfcacc7c232d538ae02e2e9` |

The normal 2026-11-29 resolution selected the security-fixed Sharp 0.35.5.
The newer 0.35.6 had been published less than pnpm 11.20.0's default 1,440-minute
minimum release age at selection time. Preserve that native policy; no age
exception, downgrade or additional `sharp-bmp` dependency is required.

The packed-host runner copies only workspace-declared patch paths after checking
their package identities match the native lock, before deriving the installed
SDK edge. pnpm 11 retains the paths in workspace configuration and hashes in the
lock. The runner compares the complete patch metadata and registry
graph unchanged, and records each copied patch's byte digest in its evidence.
Both source and isolated installed-host strict compilation remain mandatory.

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

Remove each declaration patch when an eligible upstream version expresses the
correct public contract and unpatched source plus installed-host strict
compilation passes with the same production build and offline/update journey.
Remove its native patch registration and regenerate the lock normally; an empty
patch or a suppressed original check is not removal. Reassess the asset-generator
peer when the PWA plugin no longer requires those unconditional public types.

The [qualified 2026-12-13 main](https://github.com/agent-teams-ai/sync-foundation/actions/runs/49182930731) establishes the inherited browser/offline build profile. Later dependency or source changes require their own frozen-lock and installed-runtime evidence.
