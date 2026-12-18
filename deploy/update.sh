#!/usr/bin/env bash
# Pull the latest version from GitHub and restart. Run on the server: /opt/fitness-app/deploy/update.sh
set -euo pipefail

# Wrapped in a function so bash reads the whole script before git pull can change it.
main() {
  cd /opt/fitness-app
  git pull --ff-only
  mkdir -p data && chown 1000:1000 data  # API stores the Strava sign-in here (runs as user 'node')
  if [ -f .env ] && grep -q '^TUNNEL_TOKEN=.\+' .env; then
    docker compose up -d --build
  else
    echo "No tunnel token in .env yet; updating the app only."
    docker compose up -d --build app api
  fi
  docker image prune -f >/dev/null
  docker builder prune -f >/dev/null  # build cache otherwise fills the 8 GB disk
  echo "Updated to $(git log -1 --format='%h %s')"
}
main "$@"
