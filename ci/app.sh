#!/usr/bin/env bash
# The app check (ci/SPEC.md CI-3): every check in verify, then the real app started, asked and
# restarted. It has its own Compose project and port, so it never touches your own trips.
set -eu
cd "$(dirname "$0")/.."
export APP_PORT="${CI_APP_PORT:-8765}"
compose() { docker compose -p holiday-planner-ci "$@"; }
cleanup() { compose --profile verify down --volumes --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup
url="http://127.0.0.1:$APP_PORT"

compose --profile verify build
compose run --rm verify

echo "PLAT-1: docker compose up starts the app and it answers"
compose up -d --wait app
curl -fsS "$url/api/health"
echo
curl -fsS -X POST "$url/api/actions/trip.create" -H 'content-type: application/json' \
  -d '{"input":{"name":"Kept across a restart"}}'
echo

echo "PLAT-2: published on this computer only, and the trip is still there after a restart"
compose port app 8080 | grep -q '^127\.0\.0\.1:'
compose down
compose up -d --wait app
curl -fsS "$url/api/trips" | grep -q 'Kept across a restart'
curl -fsS "$url/" | grep -q '<div id="root">'
curl -fsS "$url/api/places?q=Salzburg" | grep -q 'Salzburg'
