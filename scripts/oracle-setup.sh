#!/usr/bin/env bash
# One-command setup for Atelier on a fresh Ubuntu server (Oracle Cloud Always Free, or any VPS).
#
#   curl -fsSL https://raw.githubusercontent.com/Atelierbuild/atelier-tests/main/scripts/oracle-setup.sh | sudo bash -s -- atelier.diurnallogic.com
#
# The domain is optional. Without one, Atelier is served over plain http on the server's IP address
# (fine for a first look; run the script again with the domain once DNS points at the server).
#
# What it does (safe to run again; it updates instead of starting over):
#   - adds swap on small servers, installs Node 22, git and Caddy (web server with automatic HTTPS)
#   - opens ports 80 and 443 in the server's own firewall (Oracle images block them by default)
#   - fetches Atelier into /opt/atelier, data lives in /var/lib/atelier (database, uploads, backups)
#   - runs Atelier as a service that starts on boot and restarts if it crashes
#   - installs `atelier-update` (pull the latest code and restart) and `atelier-plan` (set someone's plan)
set -euo pipefail

DOMAIN="${1:-}"
REPO="${ATELIER_REPO:-https://github.com/Atelierbuild/atelier-tests.git}"
BRANCH="${ATELIER_BRANCH:-main}"
APP=/opt/atelier
DATA=/var/lib/atelier
ENVF=/etc/atelier.env
PORT=3000

say() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
export DEBIAN_FRONTEND=noninteractive

say "Swap (keeps small servers from running out of memory)"
if [ "$(free -m | awk '/Mem:/{print $2}')" -lt 3000 ] && ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

say "System packages"
apt-get update -y
apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https sqlite3 iptables-persistent

say "Node 22"
if ! node -v 2>/dev/null | grep -q '^v22'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

say "Caddy (HTTPS)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

say "Firewall: allow web traffic on 80 and 443"
# Oracle's Ubuntu images end the INPUT chain with a REJECT rule; the new rules must sit above it.
for p in 80 443; do
  if ! iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null; then
    n=$(iptables -L INPUT --line-numbers -n | awk '/REJECT/{print $1; exit}')
    if [ -n "$n" ]; then iptables -I INPUT "$n" -p tcp --dport $p -j ACCEPT; else iptables -A INPUT -p tcp --dport $p -j ACCEPT; fi
  fi
done
netfilter-persistent save >/dev/null 2>&1 || true

say "App user and folders"
id atelier >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin atelier
mkdir -p "$APP" "$DATA"
chown -R atelier:atelier "$DATA"

say "Fetching Atelier"
if [ -d "$APP/.git" ]; then
  sudo -u atelier git -C "$APP" fetch --quiet origin "$BRANCH"
  sudo -u atelier git -C "$APP" reset --hard --quiet "origin/$BRANCH"
else
  chown atelier:atelier "$APP"
  sudo -u atelier git clone --quiet --branch "$BRANCH" "$REPO" "$APP"
fi
cd "$APP"
sudo -u atelier npm ci --omit=dev --no-audit --no-fund

say "Settings ($ENVF)"
if [ ! -f "$ENVF" ]; then
  cat > "$ENVF" <<EOF
NODE_ENV=production
PORT=$PORT
DATA_DIR=$DATA
# Storm and Spring: paste a NEW Gemini key here (optional), then run: sudo systemctl restart atelier
GEMINI_API_KEY=
# Lesson videos inside Atelier (optional)
YOUTUBE_API_KEY=
STORM_DISABLE_POLLINATIONS=1
EOF
fi
chmod 600 "$ENVF"

say "Atelier service"
cat > /etc/systemd/system/atelier.service <<EOF
[Unit]
Description=Atelier
After=network.target

[Service]
User=atelier
WorkingDirectory=$APP
EnvironmentFile=$ENVF
ExecStart=/usr/bin/node server/index.js
Restart=always
RestartSec=3
# a little hardening
NoNewPrivileges=true
ProtectSystem=full
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now atelier
systemctl restart atelier

say "Web server"
if [ -n "$DOMAIN" ]; then SITE="$DOMAIN"; else SITE=":80"; fi
cat > /etc/caddy/Caddyfile <<EOF
$SITE {
  encode gzip zstd
  request_body {
    max_size 60MB
  }
  reverse_proxy 127.0.0.1:$PORT
}
EOF
systemctl enable caddy >/dev/null 2>&1
systemctl reload caddy || systemctl restart caddy

say "Helper commands"
cat > /usr/local/bin/atelier-update <<EOF
#!/usr/bin/env bash
# Pull the latest Atelier from GitHub and restart it.
set -e
cd $APP
sudo -u atelier git fetch --quiet origin $BRANCH
sudo -u atelier git reset --hard --quiet origin/$BRANCH
sudo -u atelier npm ci --omit=dev --no-audit --no-fund
sudo systemctl restart atelier
echo "Atelier updated to \$(sudo -u atelier git -C $APP log --oneline -1)"
EOF
cat > /usr/local/bin/atelier-plan <<EOF
#!/usr/bin/env bash
# Usage: atelier-plan someone@example.com [starter|studio|plus]
cd $APP && sudo -u atelier env DATA_DIR=$DATA node scripts/set-plan.js "\$@"
EOF
chmod +x /usr/local/bin/atelier-update /usr/local/bin/atelier-plan

say "Checking it's up"
for i in $(seq 1 20); do
  curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break
  sleep 1
done
if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null; then
  IP=$(curl -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
  echo
  echo "Atelier is running."
  if [ -n "$DOMAIN" ]; then
    echo "  Open https://$DOMAIN (the certificate appears within a minute once DNS points at $IP)"
  else
    echo "  Open http://$IP"
    echo "  For HTTPS on your domain: point a DNS A record at $IP, then run this script again with the domain."
  fi
  echo "  Sign up, then give yourself the top plan:  sudo atelier-plan you@example.com plus"
  echo "  Update after pushing to GitHub:            sudo atelier-update"
  echo "  Logs:                                      sudo journalctl -u atelier -f"
else
  echo "Atelier didn't start. See: sudo journalctl -u atelier -n 50"
  exit 1
fi
