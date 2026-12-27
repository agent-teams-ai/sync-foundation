# Reviewed native service graphs

These are disposable native Electron qualification inputs, outside the pnpm
workspace graph and public SDK. Copy the selected pair to the temporary
`native-powersync/package.json` and `package-lock.json` paths. Use online
`npm ci --ignore-scripts --no-audit --no-fund`, then the existing offline repeat.
Keep both source files byte-identical and retain the copied manifest and lock.
No dependency is resolved or updated by this preparation.

Both exact lock byte streams were recovered from the successful canonical
[run 49449925410](https://github.com/agent-teams-ai/sync-foundation/actions/runs/49449925410),
source `6d0f44c6bd89ee16e57107de83be3f5b9807f3e0`, Node24.22.3/npm11.19.1:

| Platform | Artifact | ZIP SHA-256 | Lock SHA-256 | mysql2 override |
| --- | --- | --- | --- | --- |
| Windows | [16837977214](https://github.com/agent-teams-ai/sync-foundation/actions/runs/49449925410/artifacts/16837977214) | `c45dc36a4105c9cd06ee5f71268533874cca5439e86ef2e74cc2e1fbc765da04` | `c0fcfcd6dc779f11f1c7c35b33b0b15d3dc515145ffa9a7710d8f5ac5cc14c0b` | 3.26.6 |
| macOS | [16839993623](https://github.com/agent-teams-ai/sync-foundation/actions/runs/49449925410/artifacts/16839993623) | `25660ef98897924a117238a627cf6f9a5aad0219fe7792fdc8167de7a7b7f976` | `f52dbd921a31ac8b0ff702271c03343da4bc03905980178776cc28de5b423310` | 3.26.7 |

The artifacts retained locks but no manifests. The matching manifests preserve
all npm-init values from actual job152222517231/152222517101 logs plus the exact
service dependency and platform override executed by the pinned workflow.
Their original manifest bytes were not retained, so these are source/log-derived
matching manifests, not claimed original downloaded manifest byte streams.
The two manifests remain distinct because the overrides differ. Both locks
are byte-for-byte copies, not reconstructed or regenerated snapshots.

Both jobs retain their original fail-closed lock constants, verify before
registry access, compare lock and manifest after online install, then repeat
`npm ci --offline` and compare again. The two explicit `.prettierignore` paths
protect immutable observed lock bytes; normal fixture manifests remain formatted.
The process suite independently checks the artifact hashes and manifest pairing.
Service-image1.29.1 integrity, module-core0.3.5 and test-only loopback assertion
remain in the original native setup; no service or product behavior changed.

The previous live `npm install` reproduced a different Windows graph in
[run52059045975/job160969025937](https://github.com/agent-teams-ai/sync-foundation/actions/runs/52059045975/job/160969025937):
actual lock `de076930c8866314f2a9db0d4291a5c90cd6cabc6e405277c0a084b9b3402e68`;
43 dependency records changed, including AWS/Smithy, even with mysql2 pinned.
This fix restores the existing reviewed graph rather than accepting that drift.
Local installation checks cannot qualify Windows restricted tokens/PowerShell,
macOS packaged app/PostgreSQL, sandbox or native runtime lifecycle. Those remain
required exact-head platform CI journeys before delivery.
