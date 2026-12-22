# syntax=docker/dockerfile:1
# Static build served by nginx. /api and /health go to the backend, so the
# browser sees one origin (the refresh cookie is SameSite=Strict).

FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:alpine
# BACKEND_URL is filled in by the image's template step at start-up.
ENV BACKEND_URL=http://backend:3000

COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=5 \
  CMD wget -qO- http://127.0.0.1:8080/nginx-health >/dev/null || exit 1
