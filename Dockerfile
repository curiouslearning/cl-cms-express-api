# syntax=docker/dockerfile:1
# cl-cms-api: production image (Cloud Run / any container runtime).
# glibc-based slim image so better-sqlite3 uses its prebuilt binary.

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim AS runtime
# TRUST_PROXY=1: Cloud Run's front end is one proxy hop; without it every client shares one rate-limit bucket.
ENV NODE_ENV=production \
    PORT=3000 \
    TRUST_PROXY=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
# Writable locations for the SQLite file and the local mock object store.
RUN mkdir -p data/objects && chown -R node:node data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
# Mock auth (the only provider today) must be allowed explicitly in production: -e ALLOW_MOCK_AUTH=true.
CMD ["node", "dist/server.js"]
