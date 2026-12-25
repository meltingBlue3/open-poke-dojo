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
# Preserve a single service.env on upgrades/rollback. Select by declared release schema,
# never by whether the manifest happens to exist (damaged indexed releases fail closed).
if [[ $OPD_CONTENT_PACKAGE == content/package.json ]]; then
  release_schema=$("$node_bin" -p 'require("./release.json").schema')
  case "$release_schema" in
    1) ;;
    2)
      # A switched or missing manifest also fails even when a valid legacy JSON is nearby.
      "$node_bin" -e 'const fs=require("node:fs");const crypto=require("node:crypto");const stat=fs.lstatSync("content/manifest.json");if(!stat.isFile()||stat.size<=0||stat.size>8192)process.exit(1);const raw=fs.readFileSync("content/manifest.json");if(crypto.createHash("sha256").update(raw).digest("hex")!==require("./release.json").rulesManifestSha256)process.exit(1)'
      export OPD_CONTENT_PACKAGE=content/manifest.json ;;
    *) echo "Unknown release schema" >&2; exit 1 ;;
  esac
fi
exec "$node_bin" --max-old-space-size=192 runtime/apps/server/dist/main.js
