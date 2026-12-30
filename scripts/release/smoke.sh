#!/usr/bin/env bash
# No existing database, Caddy instance, systemd unit, or network host is used.
set -euo pipefail
umask 077
repo=$(cd "$(dirname "$0")/../.." && pwd)
out=$(realpath "${1:?pass release artifact directory}")
archives=("$out"/opd-*.tar.gz)
[[ ${#archives[@]} == 1 && -f ${archives[0]} ]]
for command in initdb pg_ctl caddy openssl python3 node curl; do command -v "$command" >/dev/null; done
tmp=$(mktemp -d)
app_pid='' caddy_pid='' pg_started=''
cleanup() {
  if [[ -n $app_pid ]]; then kill "$app_pid" 2>/dev/null || true; wait "$app_pid" || true; fi
  if [[ -n $caddy_pid ]]; then kill "$caddy_pid" 2>/dev/null || true; wait "$caddy_pid" || true; fi
  if [[ -n $pg_started ]]; then pg_ctl -D "$tmp/pg" -m fast -w stop >/dev/null; fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
archive=${archives[0]}
read -r digest name < "$archive.sha256"
[[ $name == "$(basename "$archive")" ]]
installer=$out/install.py
root=$tmp/install
if python3 "$installer" stage "$archive" invalid "$root" >/dev/null 2>&1; then echo 'Accepted wrong digest' >&2; exit 1; fi
rid=$(python3 "$installer" stage "$archive" "$digest" "$root")
test ! -e "$root/current"
python3 "$installer" activate "$rid" "$root"
release=$root/current
test "$(realpath "$release")" == "$root/releases/$rid"
export OPD_WEB="$release/web" OPD_PREVIOUS_WEB="$root/shared/previous-web"
export OPD_ART="$tmp/art" OPD_BIND_IP=127.0.0.1 OPD_SITE=127.0.0.1
# Obtain three distinct unused high ports; fail if another listener races the bind.
read -r PORT OPD_HTTPS_PORT pg_port < <(python3 -c 'import socket; ss=[socket.socket() for _ in range(3)]; [s.bind(("127.0.0.1",0)) for s in ss]; print(*(s.getsockname()[1] for s in ss))')
export PORT OPD_HTTPS_PORT HOST=127.0.0.1 NODE_ENV=production OPD_NODE="$(command -v node)"
export OPD_BACKEND="127.0.0.1:$PORT" CORS_ORIGIN="https://127.0.0.1:$OPD_HTTPS_PORT"
export OPD_CONTENT_PACKAGE=content/package.json
unset OPD_BROWSE_INDEX PGLITE_DATA_DIR OPD_CONTENT_MODE PGOPTIONS
export OPD_TLS_CERT="$tmp/cert.pem" OPD_TLS_KEY="$tmp/key.pem"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' -keyout "$OPD_TLS_KEY" -out "$OPD_TLS_CERT" 2>/dev/null
export NODE_EXTRA_CA_CERTS="$OPD_TLS_CERT"
mkdir -p "$OPD_ART"/{thumbs,webp}/cn
# Non-card 1x1 WebP exists only inside this disposable directory.
for size in thumbs webp; do
  printf '%s' 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA' | base64 -d > "$OPD_ART/$size/cn/1.webp"
done
printf '{"prints":[{"printId":"cn:1"}]}' > "$tmp/art-test.json"
node "$release/deploy/check-art.mjs" "$tmp/art-test.json" "$OPD_ART"
if node "$release/deploy/check-art.mjs" "$release/content/package.json" "$OPD_ART" > /dev/null 2>&1; then echo 'Incomplete art passed check' >&2; exit 1; fi
initdb --version
openssl rand -hex 24 > "$tmp/pg-password"
initdb -D "$tmp/pg" -U opd_smoke -A scram-sha-256 --pwfile="$tmp/pg-password" --no-locale --encoding=UTF8 > "$tmp/init.log"
pg_ctl -D "$tmp/pg" -o "-c listen_addresses=127.0.0.1 -p $pg_port -c unix_socket_directories=''" -l "$tmp/pg.log" -w start >/dev/null
pg_started=yes
# Fresh local cluster + random per-run password; never accept a caller-provided DSN.
export DATABASE_URL="postgresql://opd_smoke:$(cat "$tmp/pg-password")@127.0.0.1:$pg_port/postgres"
export XDG_DATA_HOME="$tmp/caddy-data" XDG_CONFIG_HOME="$tmp/caddy-config"
printf '{\n admin off\n auto_https disable_redirects\n}\n' > "$tmp/Caddyfile"
cat "$release/deploy/Caddyfile" >> "$tmp/Caddyfile"
caddy validate --config "$tmp/Caddyfile" --adapter caddyfile
caddy run --config "$tmp/Caddyfile" --adapter caddyfile > "$tmp/proxy.log" 2>&1 &
caddy_pid=$!
start() {
  (cd "$release" && exec bash deploy/start.sh) > "$tmp/app.log" 2>&1 &
  app_pid=$!
  for _ in {1..100}; do
    kill -0 "$app_pid" "$caddy_pid" 2>/dev/null || break
    if curl --noproxy '*' --cacert "$OPD_TLS_CERT" -fsS --max-time 1 "$CORS_ORIGIN/api/health" > /dev/null 2>&1; then return; fi
    sleep 0.2
  done
  tail -n 20 "$tmp/app.log" "$tmp/proxy.log" >&2
  exit 1
}
start
node "$repo/scripts/release/client-smoke.mjs" before "$CORS_ORIGIN" "$release/content/package.json" "$tmp/state.json"
grep -E 'Vm(Peak|HWM|RSS):' /proc/"$app_pid"/status
kill -TERM "$app_pid"; wait "$app_pid"; app_pid=''
bash "$repo/scripts/release/check-web-switch.sh" "$installer" "$root" "$rid"
# Adding an external 21,696-row browse artifact must not change a previously frozen match.
export OPD_BROWSE_INDEX="$tmp/synthetic-browse.json"
node --input-type=module - "$repo/scripts/release/synthetic-browse.mjs" "$OPD_BROWSE_INDEX" <<'JS'
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const { syntheticBrowseBytes } = await import(pathToFileURL(process.argv[2]));
writeFileSync(process.argv[3],syntheticBrowseBytes(),{flag:"wx"});
JS
start
node "$repo/scripts/release/client-smoke.mjs" after "$CORS_ORIGIN" "$release/content/package.json" "$tmp/state.json"
# This is application RSS, not the PostgreSQL host total. Keep smoke checks structural;
# report hardware-dependent memory, rather than setting a flaky universal timing gate.
grep -E 'Vm(Peak|HWM|RSS):' /proc/"$app_pid"/status
