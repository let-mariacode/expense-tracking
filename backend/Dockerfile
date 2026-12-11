# syntax=docker/dockerfile:1
# One image for the API, the worker and the migration step: the command decides.
#   API:       node dist/app/server.js          (default)
#   Worker:    node dist/workers/main.js
#   Migrate:   node dist/infrastructure/database/migrate.js

FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# tsc does not copy the SQL migrations; the migrator looks for them next to its own code.
RUN cp -r src/infrastructure/database/migrations dist/infrastructure/database/migrations

# Only what runs in production, with no dev tools and no npm cache.
FROM node:24-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./

USER node
EXPOSE 3000

# Liveness only (no curl in alpine; node is already here).
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "dist/app/server.js"]
