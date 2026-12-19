#!/usr/bin/env bash
# Starts the watcher and code-server (port 8080, no auth: the only way in is the preview URL).
# Usage: start.sh <folder to open>
set -euo pipefail
FOLDER="${1:-$HOME}"
mkdir -p /tmp/burner

# Every Node process started from the VS Code terminal loads the tap (bait reads + outbound connects).
if ! grep -q burner/tap.cjs "$HOME/.bashrc" 2>/dev/null; then
  echo 'export NODE_OPTIONS="--require /opt/burner/tap.cjs"' >> "$HOME/.bashrc"
  echo 'export NODE_OPTIONS="--require /opt/burner/tap.cjs"' >> "$HOME/.profile"
  echo 'export NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false' >> "$HOME/.bashrc"
fi

env -u NODE_OPTIONS setsid nohup node /opt/burner/watcher.mjs > /tmp/burner/watcher.log 2>&1 < /dev/null &

mkdir -p "$HOME/.local/share/code-server/User"
cat > "$HOME/.local/share/code-server/User/settings.json" <<'EOF'
{
  "workbench.startupEditor": "none",
  "security.workspace.trust.enabled": false,
  "workbench.colorTheme": "Default Dark Modern",
  "terminal.integrated.defaultProfile.linux": "bash",
  "telemetry.telemetryLevel": "off"
}
EOF

# Plain env for code-server itself: the tap is for the repo's code, not the editor.
env -u NODE_OPTIONS setsid nohup code-server \
  --bind-addr 0.0.0.0:8080 --auth none \
  --disable-telemetry --disable-update-check --disable-workspace-trust --disable-getting-started-override \
  "$FOLDER" > /tmp/burner/code-server.log 2>&1 < /dev/null &

for _ in $(seq 1 80); do
  if curl -fs -o /dev/null http://127.0.0.1:8080/healthz; then echo "code-server up"; exit 0; fi
  sleep 0.25
done
echo "code-server did not start" >&2
tail -20 /tmp/burner/code-server.log >&2
exit 1
