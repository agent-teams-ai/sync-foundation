#!/usr/bin/env bash
# Same immutable images and registry in every qualification lane. A failed
# download is infrastructure failure, never a substitute service or PASS.
set -euo pipefail
for image in "$@"; do
  [[ "$image" =~ @sha256:[0-9a-f]{64}$ ]] || { echo "Unpinned qualification image" >&2; exit 1; }
  pulled=false
  for attempt in 1 2 3; do
    if timeout 120s docker pull "$image"; then pulled=true; break; fi
    if [[ "$attempt" != 3 ]]; then
      echo "Retrying the same pinned image after registry failure ($attempt/3)"
      sleep "$((attempt * 10))"
    fi
  done
  [[ "$pulled" == true ]] || exit 1
  docker image inspect "$image" >/dev/null
done
