#!/bin/sh
# The container's start: unpack and convert the installer if not done yet, then the multiplayer host and the page's server.
set -eu
sh /app/setup/install.sh
mkdir -p /state/rooms /state/saves /state/limits
echo "Diggles Everywhere is up: http://localhost:${PORT:-8080}"
cd /app/packages/client
node ../host/src/main.ts &
exec node serve.ts
