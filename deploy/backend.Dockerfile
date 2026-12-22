# syntax=docker/dockerfile:1
# Multi-stage build for the LearnSphere API and outbox worker. Build context: repository root.
#   docker build -f deploy/backend.Dockerfile --target api    -t learnsphere-api .
#   docker build -f deploy/backend.Dockerfile --target worker -t learnsphere-worker .
#   docker build -f deploy/backend.Dockerfile --target migrate -t learnsphere-migrate .
# NOTE: these assets were authored without a local Docker engine and have NOT been built or run.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --workspace=backend --include-workspace-root
COPY backend backend
RUN npx --workspace=backend prisma generate --schema backend/prisma/schema.prisma \
 && npm run build --workspace=backend

# One-shot job: applies committed migrations (never `migrate dev`, never `db push`).
FROM build AS migrate
WORKDIR /app/backend
CMD ["npx", "prisma", "migrate", "deploy"]

FROM node:${NODE_VERSION}-bookworm-slim AS prod-deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --omit=dev --workspace=backend --include-workspace-root
COPY backend/prisma backend/prisma
RUN npx --workspace=backend prisma generate --schema backend/prisma/schema.prisma

FROM node:${NODE_VERSION}-bookworm-slim AS runtime-base
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=prod-deps /app/backend/node_modules backend/node_modules
COPY --from=build /app/backend/dist backend/dist
COPY backend/package.json backend/package.json
COPY backend/prisma backend/prisma
USER node
WORKDIR /app/backend

FROM runtime-base AS api
EXPOSE 5000
# Liveness only (no secrets); orchestrators should use /api/v1/ready for traffic routing.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
STOPSIGNAL SIGTERM
CMD ["node", "dist/server.js"]

FROM runtime-base AS worker
STOPSIGNAL SIGTERM
CMD ["node", "dist/worker.js"]
