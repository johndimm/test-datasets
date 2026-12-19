#!/bin/bash
# ./run.sh      the catalog, http://localhost:8000
# ./run.sh all  also Breakdown (3000) and FilterPanel (3001). Ctrl-C stops all three.
#               Expects the three repos side by side.
cd "$(dirname "$0")" || exit 1

catalog() {
  # This computer only: http.server serves every file in this directory.
  exec python3 -m http.server 8000 --bind 127.0.0.1
}

case "${1:-}" in
  "") catalog ;;
  all) ;;
  *) echo "usage: ./run.sh [all]" >&2; exit 2 ;;
esac

for port in 8000 3000 3001; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN; then
    echo "Port $port is already in use (above). Stop that first." >&2
    exit 1
  fi
done

pids=()
stop() {
  trap '' INT TERM HUP
  for p in "${pids[@]}"; do kill -TERM -- "-$p" 2>/dev/null; done
  wait
}
trap stop EXIT
trap exit INT TERM HUP

set -m # each server gets a process group, so stopping it also stops its children
catalog </dev/null & pids+=($!)
../breakdown/run.sh </dev/null & pids+=($!)
../filterpanel-csv/run.sh </dev/null & pids+=($!)

echo "
  Catalog      http://localhost:8000
  Breakdown    http://localhost:3000
  FilterPanel  http://localhost:3001
  Ctrl-C stops all three.
"
wait
