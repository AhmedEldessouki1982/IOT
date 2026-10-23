# syntax=docker/dockerfile:1
#
# NestJS backend for the apartment IoT stack.
#
# Multi-stage: the whole dev toolchain (Nest CLI, TypeScript) stays in the
# build stage; the runtime image only carries production dependencies and the
# compiled `dist/` output.

# ---------- build ----------
FROM node:22-alpine AS build
WORKDIR /app

# Dependencies first, so this layer is cached until the lockfile changes.
COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

# ---------- runtime ----------
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist

# Persisted state (device states, history, timers). Backed by the
# `backend-data` named volume in docker-compose.yml.
RUN mkdir -p /data
VOLUME ["/data"]

EXPOSE 3000
CMD ["node", "dist/main.js"]
