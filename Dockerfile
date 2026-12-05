# The game in one image: the page built once, then a small Node server (serve.ts: the page, the game's files, saved
# games) with the multiplayer host beside it. The game's files are never in the image: setup/install.sh unpacks your
# own installer and converts it (tools/import/import.py) into the `game` volume on the first start.
# The base image by digest, so every build starts from the same bytes (NODE_IMAGE overrides it, e.g. from a mirror).
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY .npmrc package.json package-lock.json tsconfig.json ./
COPY packages/client/package.json packages/client/
COPY packages/game/package.json packages/game/
COPY packages/host/package.json packages/host/
COPY packages/kit/package.json packages/kit/
COPY packages/server/package.json packages/server/
COPY packages/sim/package.json packages/sim/
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY packages ./packages
RUN npm run build
RUN mkdir -p /runtime/@app && cp -a node_modules/ws /runtime/ && cp -a node_modules/@app/. /runtime/@app/

FROM ${NODE_IMAGE}
# What the first start needs: innoextract (the installer), python with Pillow (the pictures and models), ffmpeg (the sounds).
RUN apt-get update && apt-get install -y --no-install-recommends innoextract ffmpeg python3 python3-pil && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json tsconfig.json ./
COPY --from=build /app/packages ./packages
COPY --from=build /runtime ./node_modules
COPY setup ./setup
COPY tools ./tools
COPY re ./re
# Runs as the image's unprivileged user "node" (uid 1000), never root: it owns only the game files' and saved games'
# volumes; the code it runs is root's and read-only to it.
RUN mkdir -p /game /state && chown node:node /game /state
USER node
ENV APP_DATA_DIRS=/game/assets \
    APP_ROOMS_DIR=/state/rooms \
    SAVES_DIR=/state/saves \
    AUTH_DIR=/state/limits \
    PORT=8080
EXPOSE 8080
CMD ["sh", "/app/setup/start.sh"]
