#!/usr/bin/env bash
#
# Host-level hardening for the IoT server (10.10.0.123).
#
# Run as root ON THE SERVER:
#     sudo ./deploy/server/install.sh
#
# Idempotent: safe to re-run, and does nothing destructive. It never touches
# the wifi association, so it is safe to run over an SSH session on wlan0.
#
# Everything here is a fix for a failure that was observed in production:
#   host nginx stealing :80, empty resolv.conf, a suspended laptop, a clock
#   three weeks behind, and a frontend that crash-loops after reboot.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
STACK_DIR=/home/eldessouki/IOT

[ "$(id -u)" -eq 0 ] || { echo "run with sudo"; exit 1; }

echo "== 1. host nginx must not own :80 (the frontend container does) =="
if systemctl list-unit-files nginx.service >/dev/null 2>&1; then
  systemctl disable --now nginx 2>/dev/null || true
  # Neutralise the old site too, so a stray `systemctl enable nginx` cannot
  # silently take the port back.
  rm -f /etc/nginx/sites-enabled/iot-dashboard
  sed -i 's/listen 80;/listen 8081;/; s/listen \[::\]:80;/listen [::]:8081;/' \
    /etc/nginx/sites-available/iot-dashboard 2>/dev/null || true
  systemctl is-active nginx && echo "  WARNING: nginx still running" || echo "  nginx stopped + disabled"
fi

echo "== 2. static DNS (NetworkManager otherwise writes an empty resolv.conf) =="
install -Dm644 "$HERE/99-iot-dns.conf" /etc/NetworkManager/conf.d/99-iot-dns.conf
install -m644 "$HERE/resolv.conf" /etc/resolv.conf
systemctl reload NetworkManager 2>/dev/null || true
getent hosts archlinux.org >/dev/null && echo "  DNS ok" || echo "  WARNING: DNS not resolving"

echo "== 3. accurate clock (schedules depend on it) =="
install -m644 "$HERE/timesyncd.conf" /etc/systemd/timesyncd.conf
# ntpd.service declares Conflicts=systemd-timesyncd.service and wins the race at
# boot, leaving the clock unsynchronised. Keep exactly one NTP daemon.
systemctl disable --now ntpd 2>/dev/null || true
systemctl enable --now systemd-timesyncd

echo "== 4. keep running with the lid closed =="
install -Dm644 "$HERE/99-iot-always-on.conf" /etc/systemd/logind.conf.d/99-iot-always-on.conf
systemctl reload systemd-logind
systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null
echo "  lid ignored, sleep targets masked"

echo "== 5. wifi power saving off =="
command -v iw >/dev/null 2>&1 || pacman -S --noconfirm --needed iw >/dev/null
install -m644 "$HERE/wifi-powersave-off.service" /etc/systemd/system/wifi-powersave-off.service
systemctl daemon-reload
systemctl enable --now wifi-powersave-off.service

echo "== 6. self-healing watchdog =="
install -Dm755 "$HERE/iot-watchdog.sh" /usr/local/bin/iot-watchdog.sh
install -m644 "$HERE/iot-watchdog.service" /etc/systemd/system/iot-watchdog.service
install -m644 "$HERE/iot-watchdog.timer" /etc/systemd/system/iot-watchdog.timer
systemctl daemon-reload
systemctl enable --now iot-watchdog.timer

echo
echo "== summary =="
for u in docker iot-watchdog.timer systemd-timesyncd wifi-powersave-off nginx ntpd; do
  printf "  %-22s active=%-9s enabled=%s\n" \
    "$u" "$(systemctl is-active "$u" 2>/dev/null)" "$(systemctl is-enabled "$u" 2>/dev/null || echo n/a)"
done
echo "  lid=$(busctl get-property org.freedesktop.login1 /org/freedesktop/login1 \
    org.freedesktop.login1.Manager HandleLidSwitch | awk '{print $2}')"
echo "  sleep.target=$(systemctl is-enabled sleep.target 2>/dev/null)"
echo
echo "Done. Verify with: curl -s -o /dev/null -w '%{http_code}\\n' http://127.0.0.1/"
