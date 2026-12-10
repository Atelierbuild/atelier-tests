#!/usr/bin/env bash
# Sets up a call relay (TURN server, coturn) on the same Oracle server as Atelier.
#
# Why: calls connect browsers directly. On mobile data and some office Wi-Fi the two sides can't
# reach each other, and the call hangs on "Connecting…". The relay passes the audio/video along
# in those cases. Atelier hands out short-lived relay logins, so no password ever reaches a browser.
#
# Usage (on the server):   sudo bash /opt/atelier/scripts/oracle-turn.sh atelier.atlcandela.name.ng
# Then in Oracle Cloud, add ingress rules to the subnet's security list:
#   UDP 3478, TCP 3478, and UDP 49160-49200 (source 0.0.0.0/0)
set -euo pipefail
HOST="${1:-}"
ENVF=/etc/atelier.env
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
[ -n "$HOST" ] || { echo "Usage: sudo bash oracle-turn.sh your.domain"; exit 1; }
say() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }

say "Installing coturn"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y >/dev/null
apt-get install -y coturn >/dev/null

PUBLIC_IP=$(curl -fsS https://api.ipify.org)
PRIVATE_IP=$(hostname -I | awk '{print $1}')
SECRET=$(grep -s '^TURN_SECRET=' "$ENVF" | cut -d= -f2- || true)
[ -n "$SECRET" ] || SECRET=$(openssl rand -hex 32)

say "Writing /etc/turnserver.conf"
cat > /etc/turnserver.conf <<EOF
listening-port=3478
listening-ip=$PRIVATE_IP
relay-ip=$PRIVATE_IP
external-ip=$PUBLIC_IP/$PRIVATE_IP
min-port=49160
max-port=49200
realm=$HOST
server-name=$HOST
use-auth-secret
static-auth-secret=$SECRET
fingerprint
no-cli
no-tlsv1
no-tlsv1_1
no-multicast-peers
# Never relay into this server's own network.
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
user-quota=12
total-quota=200
log-file=syslog
simple-log
EOF
sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn 2>/dev/null || echo 'TURNSERVER_ENABLED=1' > /etc/default/coturn
systemctl enable coturn >/dev/null 2>&1
systemctl restart coturn

say "Opening the server firewall"
open_port() { # proto port
  if ! iptables -C INPUT -p "$1" --dport "$2" -j ACCEPT 2>/dev/null; then
    n=$(iptables -L INPUT --line-numbers -n | awk '/REJECT/{print $1; exit}')
    if [ -n "$n" ]; then iptables -I INPUT "$n" -p "$1" --dport "$2" -j ACCEPT; else iptables -A INPUT -p "$1" --dport "$2" -j ACCEPT; fi
  fi
}
open_port udp 3478
open_port tcp 3478
open_port udp 49160:49200
netfilter-persistent save >/dev/null 2>&1 || true

say "Telling Atelier about the relay"
sed -i '/^TURN_HOST=/d;/^TURN_SECRET=/d' "$ENVF"
printf 'TURN_HOST=%s\nTURN_SECRET=%s\n' "$HOST" "$SECRET" >> "$ENVF"
chmod 600 "$ENVF"
systemctl restart atelier

echo
echo "Call relay is running on $HOST:3478."
echo "Last step, in Oracle Cloud: Networking > your VCN > subnet > security list > Add ingress rules:"
echo "  Source 0.0.0.0/0, UDP, destination port 3478"
echo "  Source 0.0.0.0/0, TCP, destination port 3478"
echo "  Source 0.0.0.0/0, UDP, destination port range 49160-49200"
