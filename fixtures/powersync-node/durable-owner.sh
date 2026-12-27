#!/usr/bin/env bash
set -euo pipefail
node_binary="${1:?exact Node executable required}"
: "${SYNC_DURABLE_ROOT:?disposable native PostgreSQL root required}"
: "${SYNC_QUALIFICATION_OUTPUT:?source-bound evidence directory required}"
if [ "${2:-}" = connected ]; then
  export SYNC_DURABLE_CONNECTED=1
  : "${PS_CLIENT_AUTH_KEY:?actual disposable service credentials required}"
  export SYNC_QUALIFICATION_OUTPUT="$SYNC_QUALIFICATION_OUTPUT/connected-crash"
  mkdir "$SYNC_QUALIFICATION_OUTPUT"
  lock="$SYNC_DURABLE_ROOT/host-connected.lock"
  test ! -e "$lock"
  touch "$lock"
  set +e
  flock --no-fork --nonblock "$lock" "$node_binary" durable-owner.worker.ts publish
  status=$?
  set -e
  test "$status" = 137
  test -s "$SYNC_QUALIFICATION_OUTPUT/connected-before-kill.json"
  flock --no-fork --nonblock "$lock" "$node_binary" durable-owner.worker.ts reopen
  test -s "$SYNC_QUALIFICATION_OUTPUT/reconstructed-owner.json"
  exit 0
fi
lock="$SYNC_DURABLE_ROOT/host.lock"
test ! -e "$lock"
touch "$lock"
# Keep the same inode for both native owner processes. Only the first may die.
set +e
flock --no-fork --nonblock "$lock" "$node_binary" durable-owner.worker.ts publish
status=$?
set -e
test "$status" = 137
flock --no-fork --nonblock "$lock" "$node_binary" durable-owner.worker.ts reopen
test -s "$SYNC_QUALIFICATION_OUTPUT/reconstructed-owner.json"

# Separate native crash discriminator, same real PG cluster and SDK. A new
# domain, stable lock inode, SQLite file and evidence folder avoid conflation.
export SYNC_DURABLE_LOST_PUBLICATION=1
export SYNC_QUALIFICATION_OUTPUT="$SYNC_QUALIFICATION_OUTPUT/lost-publication"
mkdir "$SYNC_QUALIFICATION_OUTPUT"
lock="$SYNC_DURABLE_ROOT/host-lost-publication.lock"
test ! -e "$lock"
touch "$lock"
set +e
flock --no-fork --nonblock "$lock" "$node_binary" durable-owner.worker.ts publish
status=$?
set -e
test "$status" = 137

# The original publication and local FIFO are unchanged while three distinct
# native processes fail to reconstruct B. Restore only its exact admitted bytes.
manifest="$SYNC_QUALIFICATION_OUTPUT/candidate-B.json"
backup="$SYNC_QUALIFICATION_OUTPUT/candidate-B.valid.json"
mv "$manifest" "$backup"
flock --no-fork --nonblock "$lock" "$node_binary" durable-owner.worker.ts refuse-missing
test -s "$SYNC_QUALIFICATION_OUTPUT/refuse-missing.json"
sed 's|fixture/sync-upload/B|fixture/sync-upload/foreign|' "$backup" > "$manifest"
if cmp -s "$backup" "$manifest"; then exit 1; fi
flock --no-fork --nonblock "$lock" "$node_binary" durable-owner.worker.ts refuse-corrupt
test -s "$SYNC_QUALIFICATION_OUTPUT/refuse-corrupt.json"
mv "$backup" "$manifest"
flock --no-fork --nonblock "$lock" "$node_binary" durable-owner.worker.ts refuse-incompatible
test -s "$SYNC_QUALIFICATION_OUTPUT/refuse-incompatible.json"
flock --no-fork --nonblock "$lock" "$node_binary" durable-owner.worker.ts reopen
test -s "$SYNC_QUALIFICATION_OUTPUT/reconstructed-owner.json"
