# syntax=docker/dockerfile:1
#
# Frontend for the apartment IoT stack.
#
# Builds the Vite/React SPA, then serves the static output with nginx and
# proxies the API + Socket.IO routes to the backend container. Serving the SPA
# and the API from one origin is what lets the bundle stay free of any
# hardcoded backend URL.

# ---------- build ----------
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# ---------- runtime ----------
FROM nginx:stable-alpine AS runtime

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-proxy.inc /etc/nginx/snippets/iot-proxy.inc
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
