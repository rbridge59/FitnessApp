#!/bin/bash
# Tests the game's link to the fitness app against a real server with an empty data folder. Needs node and godot.
set -e
here=$(cd "$(dirname "$0")" && pwd)
data=$(mktemp -d); jar=$data/cookies; app=http://127.0.0.1:3977
DATA_DIR=$data PORT=3977 PUBLIC_URL=$app APP_KEY=test-key-for-link node "$here/../../server/index.mjs" > "$data/log" 2>&1 & server=$!
trap 'kill $server; rm -rf "$data"' EXIT
for i in $(seq 40); do curl -sf $app/api/health > /dev/null && break; sleep 0.25; done
curl -sf -c "$jar" -H 'Content-Type: application/json' $app/api/auth/setup -d '{"email":"t@example.com","name":"Test","password":"password1","appKey":"test-key-for-link"}' > /dev/null
today=$(date +%F)
code=$(curl -sf -b "$jar" -H 'Content-Type: application/json' $app/api/game/link -d '{"date":"'"$today"'","profile":{"riderKg":82,"bikeKg":9,"ftp":240},"workouts":[{"id":"wk-test","kind":"bike","name":"Short test","plan":"week","chosen":true,"steps":[{"label":"Warm up","seconds":60,"watts":100,"wattsEnd":150},{"label":"Hard","seconds":60,"watts":230}]}]}' | sed 's/.*"code":"\([^"]*\)".*/\1/')
XDG_DATA_HOME=$data/game godot --headless --path "$here/.." --script tests/link.gd -- $app "$code"
echo "In the history:"; curl -sf -b "$jar" $app/api/activity/workouts; echo
curl -sf -b "$jar" "$app/api/activity/stream?start=2026-12-25T12:00:00.000Z" | cut -c1-200; echo
