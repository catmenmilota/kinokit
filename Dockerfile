FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig*.json vite.config.* ./
COPY src ./src
RUN npm run build
ARG KINOKIT_REVISION=unknown
RUN node --input-type=module -e 'import {writeFileSync} from "node:fs"; writeFileSync("dist/version.json", JSON.stringify({revision: process.env.KINOKIT_REVISION || "unknown"}) + "\n")'

FROM caddy:2-alpine
ARG KINOKIT_REVISION=unknown
LABEL org.opencontainers.image.revision=$KINOKIT_REVISION
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
EXPOSE 80
