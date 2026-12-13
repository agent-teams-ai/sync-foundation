# D17a — isolated Identity-backed offline consumer

This is a separate qualification branch stacked on the already tested D13–D16
delivery, not an expansion of production Identity or product repositories.
The public Sync SDK remains independent of Identity. This reference imports
the actual published `@agent-teams/identity-contracts@0.1.0` and the Connect
transport only as fixture development dependencies. Lock integrity is taken
from the signed producer release and the pinned producer lock.

## Boundaries and acceptance

- Producer: exact Identity release source `32fdc1b768f8245f8e38a3e8544671868d205027`,
  its pinned Keycloak/JDK and native disposable realm, actual public service
  CLI and existing TEST PKCE/lifecycle helper. The runner owns fresh loopback
  PostgreSQL databases. No provider bypass, copied protocol, production
  client registration, or secret persistence.
- Consumer: the published pin/observe guards own Identity evidence semantics.
  Local access is fixed to the authenticated disposable account and synthetic
  Notes actor. Its monotonic deadline is never re-anchored on renewal.
  Current lease/denial/expiry gates both Notes feature access and the actual
  receiver, independent of client refusal. New login requires a new pin.
- Actual installed SDK: use the existing independent installed-host runner
  with a dedicated Identity mode, comparing its exact archive to native CI's
  source-bound artifact. Use one real SQLite queue, native PowerSync and one
  PostgreSQL effect/receipt. Original queue retained through access expiry
  and actual lifecycle suspension, same-ID replay after explicit fresh login.
- Natural lease expiry and genuine producer suspension are mandatory; no
  fake response or clock used to claim the service integration passed.
  No token or credential capture is logged. Provider/service termination
  requires observed cleanup. This is a volatile bounded test consumer, not
  a complete production BFF with durable revocation high-water marks, local
  permission policy, refresh-token custody or authenticated native shell.

Estimated ~350 implementation/test LOC plus workflow/pins; complexity 8/10,
target reliability 9/10, pre-CI confidence 6/10. Review typed and lock checks,
real provider startup, positive/negative scenario, exact artifact and cleanup.
Do not call implementation complete before the real independent job passes.

## Qualification hardening

The same fixed PostgreSQL and PowerSync image digests are pulled with a bounded
three-attempt retry on registry errors; no fallback image, mirror, test skip or
privilege change. The no-WAN lane still starts its actual PG container with
network none, after the pinned image is verified locally. This addresses the
observed Docker Hub authentication endpoint timeouts/500s without changing the
E2E assertion or release predicate. The Identity lane also proves actual
replication token expiry is bounded by its admitted lease, denial refuses new
credentials, and both disposable HTTP services stop after owned cancellation.

### Native provider shutdown qualification

At `fba5df6`, the actual provider, Identity and offline client reached all
positive and negative functional witnesses, but teardown failed on the native
Keycloak exit status ([run 48868871301](https://github.com/agent-teams-ai/sync-foundation/actions/runs/48868871301)).
No complete test PASS is claimed. The pinned Keycloak 26.8.2 `kc.sh` owns
SIGTERM forwarding and waits for its JVM. The producer uses 15 seconds of
grace before forced termination. Use the existing node-or-bun native
acquire/cleanup hook for this specialized Linux provider lifetime: retain the
spawn synchronously, let the script complete TERM forwarding, require the
documented terminal status and closed endpoint, and fail even if emergency
reclamation of the dedicated process group was necessary. The ordinary
Identity Node service and finite producer commands still use the standard
adapter. This is a provider-specific fixture hook, not a general process
supervisor or new Sync SDK runtime dependency.

At `e7d7aac`, the functional journey again completed, but Identity's own
asynchronous service cleanup exceeded the standard executor escalation and
reported SIGKILL ([run 48870633873](https://github.com/agent-teams-ai/sync-foundation/actions/runs/48870633873)).
The existing specialized bounded service adapter now owns both of the native
TEST services. Identity must report a natural numeric exit of zero; only
Keycloak retains the producer's documented 143/SIGTERM convention. Both
endpoints must be closed. Finite credential/lifecycle commands continue to
use the standard executor. No forced termination or incomplete custody is
accepted as a test PASS.
