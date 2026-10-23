# Shared reverse-proxy settings for every backend route.
# Included by each proxied `location` in nginx.conf.

proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;

# Socket.IO upgrades a plain HTTP request to a WebSocket; these two headers
# are what let the handshake pass through nginx.
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection $connection_upgrade;

# Long-lived sockets must not be cut off by the default 60s read timeout.
proxy_read_timeout 600s;
proxy_send_timeout 600s;
