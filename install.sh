#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
project="$(pwd -P)"
node_path="$(command -v node)"
[[ "$project" =~ ^[/A-Za-z0-9._-]+$ && "$node_path" =~ ^[/A-Za-z0-9._-]+$ ]] || { echo "Use an app and Node path without spaces or special characters."; exit 1; }
npm ci --omit=dev --ignore-scripts
mkdir -p "$HOME/.config/systemd/user"
umask 077
if [[ ! -e "$HOME/.config/needoh-hunter.env" ]]; then
  printf '# EXE_OWNER_EMAIL=you@example.com\n# VAPID_SUBJECT=mailto:you@example.com\n' > "$HOME/.config/needoh-hunter.env"
fi
unit="$HOME/.config/systemd/user/needoh-hunter.service"
candidate="$(mktemp)"
trap 'rm -f "$candidate"' EXIT
cat > "$candidate" <<UNIT
[Unit]
Description=NeeDoh Hunter
After=network-online.target
 
[Service]
WorkingDirectory=$project
Environment=PORT=8000
EnvironmentFile=-%h/.config/needoh-hunter.env
ExecStart=$node_path $project/server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
UMask=0077
 
[Install]
WantedBy=default.target
UNIT
if [[ -f "$unit" ]] && ! cmp -s "$candidate" "$unit"; then
  echo "An existing different NeeDoh Hunter service was found; not replacing it."
  exit 1
fi
install -m 600 "$candidate" "$unit"
systemctl --user daemon-reload
systemctl --user enable --now needoh-hunter.service
