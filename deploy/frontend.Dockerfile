# syntax=docker/dockerfile:1
# Static React build served by nginx. Build context: repository root.
#   docker build -f deploy/frontend.Dockerfile -t learnsphere-web .
# NOTE: authored without a local Docker engine; NOT built or run.
# Only VITE_* values are baked in and they are PUBLIC. Never pass secrets as build args.
ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --workspace=frontend --include-workspace-root
COPY frontend frontend
RUN npm run build --workspace=frontend

FROM nginx:1.27-alpine AS web
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
