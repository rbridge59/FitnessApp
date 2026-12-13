#!/usr/bin/env bash
# One-time setup on a fresh Debian 12/13 LXC or VM. Run as root:
#   bash <(curl -fsSL https://raw.githubusercontent.com/rbridge59/FitnessApp/main/deploy/install.sh)
# (the repo is private, so instead copy this file over or clone first; see docs/proxmox.md)
set -euo pipefail

if ! command -v docker >/dev/null; then
  apt-get update
  apt-get install -y ca-certificates curl git
  curl -fsSL https://get.docker.com | sh
fi

DIR=/opt/fitness-app
if [ ! -d "$DIR/.git" ]; then
  echo "Clone the repo to $DIR first (see docs/proxmox.md)"; exit 1
fi
cd "$DIR"

if [ ! -f .env ]; then
  read -rp "Paste your Cloudflare tunnel token: " token
  printf 'TUNNEL_TOKEN=%s\n' "$token" > .env
  chmod 600 .env
fi

mkdir -p data && chown 1000:1000 data
docker compose up -d --build
echo "Done. Local check: http://$(hostname -I | awk '{print $1}'):8080"
