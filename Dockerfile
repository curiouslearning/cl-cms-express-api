# syntax=docker/dockerfile:1
# cl-cms-api: production image (Cloud Run / any container runtime).

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts ./
COPY src ./src
COPY scripts/db.ts ./scripts/db.ts
COPY drizzle ./drizzle
RUN npm run build
# After the build: the spec (CLT-131) is read at run time only, so editing it never re-runs the build.
COPY docs/game-developer-spec ./docs/game-developer-spec

FROM node:22-bookworm-slim AS runtime
# TRUST_PROXY=1: Cloud Run's front end is one proxy hop; without it every client shares one rate-limit bucket.
ENV NODE_ENV=production \
    PORT=3000 \
    TRUST_PROXY=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# Migrations for the one-off `node dist/db.js migrate` (resolved from the working directory /app).
COPY --from=build /app/drizzle ./drizzle
# The game developer spec (CLT-131), read at start-up from the working directory and served at /api/public/developer-spec.
COPY --from=build /app/docs/game-developer-spec ./docs/game-developer-spec
# Writable location for the local mock object store.
RUN mkdir -p data/objects && chown -R node:node data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
# Mock auth must be allowed explicitly in production (-e ALLOW_MOCK_AUTH=true); Firebase auth needs nothing.
# Migrations: run the same image with `node dist/db.js migrate`.
CMD ["node", "dist/server.js"]
