#!/usr/bin/env bash
# The app check (ci/SPEC.md CI-3): every check in verify, then the real app started, asked and
# restarted. It has its own Compose project and port, so it never touches your own trips.
set -eu
cd "$(dirname "$0")/.."
export APP_PORT="${CI_APP_PORT:-8765}"
export PRESENT_PORT="${CI_PRESENT_PORT:-8766}"
compose() { docker compose -p holiday-planner-ci "$@"; }
cleanup() { compose --profile verify down --volumes --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup
url="http://127.0.0.1:$APP_PORT"

if [ -d connect ]; then
  echo "AI-14: the connect script, tried with PowerShell"
  docker run --rm -v "$PWD:/repo:ro" mcr.microsoft.com/dotnet/sdk:8.0-alpine pwsh -NoProfile -File /repo/connect/test.ps1
fi

compose --profile verify build
compose run --rm verify

echo "PLAT-1: docker compose up starts the app and it answers"
compose up -d --wait
curl -fsS "$url/api/health"
echo
curl -fsS -X POST "$url/api/actions/trip.create" -H 'content-type: application/json' \
  -d '{"input":{"name":"Kept across a restart"}}'
echo

echo "AI-8, AI-15: the assistant connection in the running app answers, started as the plugin file gives it"
# The command held in the file, pointed at the check's own container.
command="$(python3 -c '
import json, shlex, zipfile
server = json.loads(zipfile.ZipFile("dist/holiday-planner.plugin").read(".mcp.json"))["mcpServers"]["holiday-planner"]
words = [server["command"], *server["args"]]
print(shlex.join(w.replace("holiday-planner-app-1", "holiday-planner-ci-app-1") for w in words))
')"
answers="$({
  printf '%s\n' \
    '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"ci","version":"1"}}}' \
    '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
    '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_trips","arguments":{}}}' \
    '{"jsonrpc":"2.0","id":3,"method":"tools/list"}'
  sleep 3
} | eval "timeout 60 $command")"
grep -q 'Kept across a restart' <<<"$answers"
grep -q '"draft_save"' <<<"$answers"

echo "AI-9: the app reaches the reader, and the reader's browser starts"
compose exec -T app node -e "fetch(process.env.READER_URL + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
compose exec -T reader node --input-type=module -e "import { chromium } from 'playwright-core'; await (await chromium.launch()).close()"

echo "PLAT-2: published on this computer only, and the trip is still there after a restart"
compose port app 8080 | grep -q '^127\.0\.0\.1:'
compose port app 8081 | grep -q '^127\.0\.0\.1:'
test "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PRESENT_PORT/")" = 403
compose down
compose up -d --wait
curl -fsS "$url/api/trips" | grep -q 'Kept across a restart'
curl -fsS "$url/" | grep -q '<div id="root">'
curl -fsS "$url/api/places?q=Salzburg" | grep -q 'Salzburg'
