#!/usr/bin/env bash
#
# Self-healing guard for the IoT dashboard stack.
#
# Runs every 2 minutes from iot-watchdog.timer. It exists because the failure
# modes on this box are all silent ones:
#
#   * after a reboot Docker can hand a container a stale network sandbox, so the
#     frontend starts without an interface and nginx dies with
#     "host not found in upstream backend" - the container crash-loops and the
#     site is down while the daemon still looks healthy;
#   * a container can die at any time and `restart: unless-stopped` only covers
#     process exit, not a wedged daemon or an unhealthy container.
#
# Everything below is idempotent: it does nothing when the stack is fine.
set -uo pipefail

DIR=/home/eldessouki/IOT
FAILS=/run/iot-watchdog.fails
cd "$DIR" || { echo "watchdog: $DIR missing"; exit 0; }

# 1. the daemon itself must be running
if ! systemctl is-active --quiet docker; then
  echo "watchdog: docker inactive -> start"
  systemctl start docker
  sleep 5
fi

# 2. any container not running -> bring the stack up (no rebuild)
need_up=0
for c in iot-mosquitto iot-backend iot-frontend; do
  st=$(docker inspect -f "{{.State.Status}}" "$c" 2>/dev/null || echo missing)
  if [ "$st" != "running" ]; then
    echo "watchdog: $c is $st -> compose up"
    need_up=1
  fi
done
if [ "$need_up" = 1 ]; then
  docker compose up -d --no-build >/dev/null 2>&1
  sleep 8
fi

# 3. unhealthy container -> restart just that one
for c in iot-backend iot-frontend; do
  h=$(docker inspect -f "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}" "$c" 2>/dev/null || echo none)
  if [ "$h" = "unhealthy" ]; then
    echo "watchdog: $c unhealthy -> restart"
    docker restart "$c" >/dev/null 2>&1
  fi
done

# 4. end-to-end probe; two consecutive failures -> recreate the frontend.
#    Recreating (not restarting) is what clears a stale network sandbox.
if curl -fsS -m 5 -o /dev/null http://127.0.0.1/ 2>/dev/null; then
  rm -f "$FAILS"
else
  n=$(cat "$FAILS" 2>/dev/null || echo 0)
  n=$((n + 1))
  echo "$n" > "$FAILS"
  echo "watchdog: HTTP probe failed ($n/2)"
  if [ "$n" -ge 2 ]; then
    echo "watchdog: recreating frontend"
    docker compose up -d --no-build --force-recreate frontend >/dev/null 2>&1
    rm -f "$FAILS"
  fi
fi
