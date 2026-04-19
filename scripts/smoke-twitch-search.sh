#!/usr/bin/env bash
# Live smoke test for the twitch/search-videos adapter.
#
# Runs a known-good query and fails loudly if the row count is zero, which is
# the signal that Twitch has changed either the search page URL shape or the
# data-a-target selector contract documented in docs/opencli-twitch-discovery.md.
#
# Requires a running OpenCLI daemon + Chrome with the Browser Bridge extension.
# Intended to be run manually before tagging a release or when investigating
# a failure.
set -euo pipefail

QUERY="${1:-elden ring}"
LIMIT="${2:-5}"

OPENCLI_BIN="${OPENCLI_BIN:-opencli}"

echo "Running: $OPENCLI_BIN twitch search-videos \"$QUERY\" --limit $LIMIT --format json"
output=$("$OPENCLI_BIN" twitch search-videos "$QUERY" --limit "$LIMIT" --format json)

count=$(printf '%s' "$output" | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{try{console.log(JSON.parse(s).length)}catch{console.log(0)}})')

if [[ "$count" -eq 0 ]]; then
    echo "SMOKE FAIL: zero rows returned for query '$QUERY'" >&2
    echo "Likely DOM contract break. See docs/opencli-twitch-discovery.md." >&2
    exit 1
fi

echo "SMOKE OK: $count rows"
