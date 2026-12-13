#!/usr/bin/env bash
# Pull the latest version from GitHub and restart. Run on the server: /opt/fitness-app/deploy/update.sh
set -euo pipefail
cd /opt/fitness-app
git pull --ff-only
if [ -f .env ] && grep -q '^TUNNEL_TOKEN=.\+' .env; then
  docker compose up -d --build
else
  echo "No tunnel token in .env yet; updating the app only."
  docker compose up -d --build app
fi
docker image prune -f >/dev/null
echo "Updated to $(git log -1 --format='%h %s')"
