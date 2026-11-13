#!/usr/bin/env bash
#
# Move the server onto the wired link with a fixed address.
#
# Run as root ON THE SERVER, with an Ethernet cable plugged in:
#     sudo ./deploy/server/network-wired.sh
#
# WHY: on Wi-Fi this box was unusable. Two managers (iwd + NetworkManager)
# contended for wlan0, NetworkManager randomised the hardware address on every
# scan, the MAC changed four times in an hour, and the association collapsed
# repeatedly. Because clients cache IP->MAC mappings, whichever device talked
# least (a phone) kept sending frames to a MAC that no longer existed: the site
# "worked on the laptop, not on the phone" and the access point silently
# dropped the packets, so nginx logged nothing.
#
# The wire removes the whole class of problem: one interface, one permanent
# MAC, one address that never moves.
#
# !! This script changes the address you may be connected through. It runs a
# !! 150s automatic rollback to DHCP + Wi-Fi in case the static config does not
# !! come up. Cancel that rollback once you have confirmed the new address.
set -euo pipefail

IFACE=enp3s0
CON=Wired
ADDR=10.10.0.123/24
GW=10.10.0.1
DNS="1.1.1.1 10.10.0.1"

[ "$(id -u)" -eq 0 ] || { echo "run with sudo"; exit 1; }
ip link show "$IFACE" >/dev/null 2>&1 || { echo "$IFACE not found"; exit 1; }
[ "$(cat /sys/class/net/$IFACE/carrier 2>/dev/null)" = "1" ] || {
  echo "no carrier on $IFACE - plug the cable in first"; exit 1; }

# --- safety net -------------------------------------------------------------
cat > /usr/local/bin/net-rollback.sh <<EOF
#!/bin/bash
sleep 150
exec >>/var/log/net-wired.log 2>&1
set -x
nmcli con mod "$CON" ipv4.method auto ipv4.addresses "" ipv4.gateway "" ipv4.dns ""
nmcli con up "$CON"
ip link set wlan0 up 2>/dev/null || true
iwctl station wlan0 connect ahmedEldessouki 2>/dev/null || true
EOF
chmod +x /usr/local/bin/net-rollback.sh
setsid nohup /usr/local/bin/net-rollback.sh >/dev/null 2>&1 &

# --- stop the wifi stack taking the address back ----------------------------
ip link set wlan0 down 2>/dev/null || true
printf '[keyfile]\nunmanaged-devices=interface-name:wlan0\n' \
  > /etc/NetworkManager/conf.d/99-iot-unmanaged-wlan0.conf
systemctl disable --now iwd 2>/dev/null || true
systemctl reload NetworkManager

# --- fix the wired address --------------------------------------------------
nmcli con mod "$CON" \
  ipv4.method manual \
  ipv4.addresses "$ADDR" \
  ipv4.gateway "$GW" \
  ipv4.dns "$DNS" \
  connection.autoconnect yes
nmcli con down "$CON" || true
nmcli con up "$CON"

echo
echo "Now verify from another machine:  curl -s -o /dev/null -w '%{http_code}\\n' http://10.10.0.123/"
echo "Then cancel the rollback:          sudo pkill -f net-rollback.sh"
