#!/usr/bin/env bash
set -euo pipefail
node_binary="${1:?exact Node executable required}"
: "${SYNC_DURABLE_ROOT:?disposable native PostgreSQL root required}"
: "${SYNC_QUALIFICATION_OUTPUT:?source-bound evidence directory required}"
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
