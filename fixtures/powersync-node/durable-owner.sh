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

# Separate native crash discriminator, same real PG cluster and SDK. A new
# domain, stable lock inode, SQLite file and evidence folder avoid conflation.
: "${SYNC_LMU_TEST_PROXY:?exact LMU test producer required}"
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
flock --no-fork --nonblock "$lock" "$node_binary" durable-owner.worker.ts reopen
test -s "$SYNC_QUALIFICATION_OUTPUT/reconstructed-owner.json"
