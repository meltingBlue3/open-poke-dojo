#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?set the dedicated test database URL}"
: "${CORS_ORIGIN:?set the public HTTPS origin including its port}"
: "${OPD_CONTENT_PACKAGE:?set the bundled content path}"
[[ ${NODE_ENV:-} == production && ${HOST:-} == 127.0.0.1 && -z ${PGLITE_DATA_DIR:-} && -z ${OPD_CONTENT_MODE:-} ]] || {
  echo "Expected production mode, loopback host, and a PostgreSQL package configuration" >&2; exit 1;
}
node_bin=${OPD_NODE:-/usr/bin/node}
[[ -x $node_bin && $("$node_bin" -p 'process.versions.node.split(".")[0]') == 24 ]] || {
  echo "Set OPD_NODE to an absolute Node 24 executable path" >&2; exit 1;
}
exec "$node_bin" --max-old-space-size=192 runtime/apps/server/dist/main.js
