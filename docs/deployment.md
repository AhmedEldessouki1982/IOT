# Deployment — apartment IoT stack on `iot-server` (10.10.0.123)

Three containers, one compose project, one origin:

```
browser ──► 10.10.0.123:80  ┌─ iot-frontend (nginx:stable-alpine) ─┐
                            │  /              static SPA          │
                            │  /api/ /devices/ /sonoff/ /socket.io/│
                            └──────────────► iot-backend:3000 ────┘
                                                   │
                                          iot-mosquitto:1883 ◄── Sonoff switches
```

| Service | Image | Published | Purpose |
|---|---|---|---|
| `iot-frontend` | built from `frontend/` | **80** | SPA + reverse proxy for the backend |
| `iot-backend` | built from `nestjs/` | internal only | REST, WebSocket, MQTT bridge |
| `iot-mosquitto` | `eclipse-mosquitto:2` | **1883** | broker for the Tasmota switches |

Why one origin: the frontend bundle carries **no API URL** (`VITE_API_URL` is
empty by default). Every call is relative, so nginx proxies it, the browser
never makes a cross-origin request, and there is no CORS to maintain. The same
rule holds in dev via the Vite proxy in `frontend/vite.config.ts`.

## Layout on the server

| Path | Contents |
|---|---|
| `~/IOT` | this repository (the deployment source) |
| `~/IOT/.env` | production environment, mode `600`, git-ignored |
| `~/IOT.old-20261023` | previous checkout, kept as a rollback |
| `~/nginx-backup-20261023/iot-dashboard.nginx` | host nginx site that used to own :80 |

Volumes: `iot_backend-data` → `/data` (device states, history, timers),
`iot_mosquitto-data` → `/mosquitto/data` (retained messages).

## First deploy

```bash
ssh eldessouki@10.10.0.123
cd ~/IOT
cp .env.example .env && chmod 600 .env   # edit CORS_ORIGIN / switch registry
docker compose build
docker compose up -d
docker compose ps                        # all three must read (healthy)
```

The host nginx previously served the old build from `~/IOT/frontend/dist` on
:80. Our frontend container needs that port, so the service was disabled:

```bash
sudo systemctl disable --now nginx
```

`docker.service` is **enabled** at boot and every container runs with
`restart: unless-stopped`, so a reboot brings the stack back without a login.

## Verify

```bash
# static app + proxied API + websocket handshake
curl -sI  http://10.10.0.123/                    # 200
curl -s   http://10.10.0.123/api/timers          # []
curl -s   http://10.10.0.123/devices             # []
curl -s  "http://10.10.0.123/socket.io/?EIO=4&transport=polling"   # 0{"sid":...}
```

Full pipeline test without touching hardware — inject a Tasmota-style state
and watch it appear through the API:

```bash
docker exec iot-mosquitto mosquitto_pub -h 127.0.0.1 -t stat/omarRoom/POWER1 -m ON -r
curl -s http://10.10.0.123/devices
# [{"deviceId":"omarRoom-g1","type":"switch","state":{"on":true},...}]

# and the outbound direction
curl -s -X POST -H 'Content-Type: application/json' \
     -d '{"on":false}' http://10.10.0.123/devices/omarRoom-g1/command
docker exec iot-mosquitto mosquitto_sub -h 127.0.0.1 -t cmnd/omarRoom/POWER1 -C 1 -W 5
# OFF
```

Clean up the synthetic state afterwards:

```bash
docker exec iot-mosquitto mosquitto_pub -h 127.0.0.1 -t stat/omarRoom/POWER1 -n -r
docker compose down -v && docker compose up -d      # drops the stored state
```

## Operating

```bash
cd ~/IOT
docker compose ps
docker compose logs -f backend
docker compose logs -f mosquitto
docker compose restart backend
```

Update after a repo change:

```bash
rsync -az --delete --exclude node_modules --exclude dist --exclude .vite \
      --exclude '*.log' ./ eldessouki@10.10.0.123:~/IOT/
ssh eldessouki@10.10.0.123 'cd ~/IOT && docker compose up -d --build'
```

The `.env` is deliberately **not** excluded above only because this runbook
assumes the server copy is identical. Add `--exclude .env` to keep the server's
own values (it is git-ignored, so a plain rsync otherwise overwrites it), and
edit `.env` in place on the server.

## Network: wired, with a fixed address

The server **must** be on the Ethernet cable. `deploy/server/network-wired.sh`
performs the move (`sudo ./deploy/server/network-wired.sh`, cable plugged in
first); it runs a 150 s rollback to DHCP + Wi-Fi in case the static config does
not come up, so cancel it once `http://10.10.0.123/` answers from another
machine:

```bash
sudo pkill -f net-rollback.sh
```

What it changes:

| Item | Value |
|---|---|
| Interface | `enp3s0` (wire) — `wlan0` is deliberately left down |
| Address | static `10.10.0.123/24`, gateway `10.10.0.1`, DNS `1.1.1.1 10.10.0.1` |
| Wi-Fi | `iwd` disabled, `wlan0` unmanaged by NetworkManager |
| MAC | permanent NIC address `c8:0a:a9:7e:84:61` |

Verify:

```bash
ip -4 addr show enp3s0 | grep inet            # 10.10.0.123/24
ip route | grep default                       # via 10.10.0.1 dev enp3s0
ip -4 addr show wlan0 2>/dev/null | grep inet || echo "wifi off"
systemctl is-enabled iwd nginx                # disabled, disabled
```

Then, in the router's DHCP settings, add a reservation for MAC
`c8:0a:a9:7e:84:61` → `10.10.0.123`. `.123` is set statically on the host and
quite possibly inside the DHCP pool: a reservation stops the router handing
`.123` to some other device first, which would produce an address conflict that
looks exactly like "the site is down".

## Always-on hardening (run once per server)

The server is a laptop (HP Pavilion dv6) that must stay reachable with the lid
shut. `deploy/server/` holds the host-level fixes, and
`sudo ./deploy/server/install.sh` applies all of them idempotently.

Each item exists because of a failure that actually happened:

| Item | Failure it prevents |
|---|---|
| `nginx` disabled + old site repointed to `:8081` | Host nginx took `:80` back after a reboot and served a stale `root` (`500`) while proxying `/api` to a dead `localhost:3001` (`502`). |
| Static `/etc/resolv.conf` + NetworkManager `dns=none` | NetworkManager rewrote `resolv.conf` with **no nameservers** (it reported the interface it does not own as disconnected), so every `docker build` / `pacman -Syu` failed with "Temporary failure in name resolution". |
| `systemd-timesyncd`, `ntpd` disabled | `ntpd.service` declares `Conflicts=systemd-timesyncd.service` and won the boot race, leaving the clock unsynchronised ~3 weeks in the past — so the 19:00/07:00 circuit schedule fired at the wrong time. Fix NTP servers are pinned in `timesyncd.conf` (`1.1.1.1:123` is filtered on this LAN). |
| logind `HandleLidSwitch=ignore`, sleep targets masked | Closing the lid suspended the machine: dashboard and every scheduled circuit went offline. |
| `wifi-powersave-off.service` | Wifi power saving caused stalls and dropped associations on an unattended box. |
| Wired link + static `10.10.0.123`, `iwd` disabled, `wlan0` unmanaged | **"Works on the laptop, not on the phone."** `iwd` and NetworkManager both managed `wlan0`; NM randomised the MAC on every scan (`0A:32…` → `72:4B…` → `BA:D6…` → `46:2B…` in under an hour) and the association collapsed repeatedly. Clients cache IP→MAC, so the device that talked least (a phone) kept sending frames to a MAC that no longer existed: the AP dropped them silently, so nginx logged nothing and the browser said "connection refused". Wired means one interface, one permanent MAC (`c8:0a:a9:7e:84:61`), one address. |
| `iot-watchdog.timer` (every 2 min) | After a reboot Docker can hand a container a **stale network sandbox**; the frontend then starts with no interface and crash-loops on `host not found in upstream "backend"`. The watchdog re-ups a dead stack, restarts an unhealthy container, and force-recreates the frontend after two failed HTTP probes. |

`frontend/nginx.conf` carries the matching code-side fix: `resolver 127.0.0.11`
plus `proxy_pass $backend_upstream`, so nginx resolves the backend **per
request** instead of once at startup and can no longer refuse to boot while
Docker's DNS is still coming up.

Prove it rather than assume it — the only real test is a cold boot:

```bash
ssh eldessouki@10.10.0.123 'sudo systemctl reboot'
# host returns in ~50s, site answers within ~5s of that
curl -s -o /dev/null -w '%{http_code}\n' http://10.10.0.123/          # 200
ssh eldessouki@10.10.0.123 'cd ~/IOT && docker compose ps'             # 3x healthy
```

## Rollback

```bash
# back to the old frontend + host nginx
cd ~/IOT && docker compose down
sudo cp ~/nginx-backup-20261023/iot-dashboard.nginx /etc/nginx/sites-available/iot-dashboard
sudo systemctl enable --now nginx
```

The previous checkout is intact at `~/IOT.old-20261023`.

---

## Phase 2: broker authentication

The broker runs with `allow_anonymous true` for the LAN-only phase. Closing
that gap requires credentials on the broker **and** on every switch.

```bash
# on the server, inside ~/IOT
docker run --rm -it -v "$PWD/mosquitto/config:/m" eclipse-mosquitto:2 \
  mosquitto_passwd -c -b /m/passwd iot '<broker-password>'
chmod 600 mosquitto/config/passwd
```

`mosquitto/config/mosquitto.conf`:

```conf
allow_anonymous false
password_file /mosquitto/config/passwd
```

Then, per switch (one at a time — each command reboots the device):

```
MqttUser iot
MqttPassword <broker-password>
```

Do the broker restart and the device re-provisioning in the **same window**:
between them the switches cannot connect. If a device is unreachable, keep
`allow_anonymous true` until it is back, or it will drop off the network.

## Phase 3: move the switches to this broker

All switches still point at `10.10.0.3` (the development laptop), so this
server's dashboard shows an empty house. When the devices are reachable, per
switch:

```
MqttHost 10.10.0.123
```

Each command reboots the device. After the reboot confirm it reconnects
(`MqttCount 1` in its web UI, and its `stat/<base>/#` traffic appears in
`docker logs -f iot-mosquitto`).

**Only one backend may drive the switches.** Once devices move here, stop the
old backend/broker on `10.10.0.3` — two backends both publishing `cmnd/` will
send duplicate commands to every relay.

## Known gaps

- `allow_anonymous true` on the broker (phase 2).
- The backend has no `/health` route; the container healthcheck uses
  `/api/timers`.
