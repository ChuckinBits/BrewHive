#!/bin/sh
# Starts the server in its container. Docker makes the data folder as root, so it's handed to the
# container's own user first, and the server runs as that user.
set -e
if [ "$(id -u)" = 0 ]; then
  chown -R node:node /data
  exec setpriv --reuid=node --regid=node --init-groups node server/src/node.ts
fi
exec node server/src/node.ts
