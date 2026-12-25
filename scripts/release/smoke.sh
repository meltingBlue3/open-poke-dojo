#!/usr/bin/env bash
# No existing database, Caddy instance, systemd unit, or network host is used.
set -euo pipefail
umask 077
repo=$(cd "$(dirname "$0")/../.." && pwd)
out=$(realpath "${1:?pass release artifact directory}")
archives=("$out"/opd-*.tar.gz)
[[ ${#archives[@]} == 1 && -f ${archives[0]} ]]
for command in initdb pg_ctl psql caddy openssl python3 node curl timeout; do command -v "$command" >/dev/null; done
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
if python3 "$installer" stage "$archive" "$digest" "$root" >/dev/null 2>&1; then echo 'Overwrote immutable release' >&2; exit 1; fi
python3 "$installer" activate "$rid" "$root"
release=$root/current
test "$(realpath "$release")" == "$root/releases/$rid"
export OPD_WEB="$release/web" OPD_ART="$tmp/art" OPD_BIND_IP=127.0.0.1 OPD_SITE=127.0.0.1
# Obtain three distinct unused high ports; fail if another listener races the bind.
read -r PORT OPD_HTTPS_PORT pg_port < <(python3 -c 'import socket; ss=[socket.socket() for _ in range(3)]; [s.bind(("127.0.0.1",0)) for s in ss]; print(*(s.getsockname()[1] for s in ss))')
export PORT OPD_HTTPS_PORT HOST=127.0.0.1 NODE_ENV=production OPD_NODE="$(command -v node)"
export OPD_BACKEND="127.0.0.1:$PORT" CORS_ORIGIN="https://127.0.0.1:$OPD_HTTPS_PORT"
export OPD_CONTENT_PACKAGE=content/package.json
# Smoke client uses an independent fixture, never an extracted duplicate rules file.
version=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1])).contentVersion' "$release/release.json")
schema=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1])).schema' "$release/release.json")
if [[ $schema == 2 ]]; then
  oracle="$repo/content/source/presets"
  rules_file="$release/content/manifest.json"
else
  oracle="$repo/content/packages/$version.json"
  rules_file="$release/content/package.json"
fi
synthetic_oracle="$repo/content/packages/cn-multi-7.3-d.json"
(cd "$release/content" && sha256sum -- *) > "$tmp/original-digests"
unset OPD_BROWSE_INDEX PGLITE_DATA_DIR OPD_CONTENT_MODE PGOPTIONS
export OPD_TLS_CERT="$tmp/cert.pem" OPD_TLS_KEY="$tmp/key.pem"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' -keyout "$OPD_TLS_KEY" -out "$OPD_TLS_CERT" 2>/dev/null
export NODE_EXTRA_CA_CERTS="$OPD_TLS_CERT"
mkdir -p "$OPD_ART"/{thumbs,webp}
# Non-card 1x1 WebP exists only inside this disposable directory.
for size in thumbs webp; do
  printf '%s' 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA' | base64 -d > "$OPD_ART/$size/1.webp"
done
printf '{"prints":[{"printId":1}]}' > "$tmp/art-test.json"
node "$release/deploy/check-art.mjs" "$tmp/art-test.json" "$OPD_ART"
if node "$release/deploy/check-art.mjs" "$rules_file" "$OPD_ART" > /dev/null 2>&1; then echo 'Incomplete art passed check' >&2; exit 1; fi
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
if [[ $schema == 2 ]]; then
  # Repack corrupted indexed content with a valid outer archive checksum. The inner
  # artifact check must reject it without activating or replacing the good release.
  mkdir -p "$tmp/broken"
  cp -R "$release/content" "$release/release.json" "$tmp/broken/"
  damaged_rules=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1])).artifactFile' "$tmp/broken/content/manifest.json")
  printf 'corrupt' >> "$tmp/broken/content/$damaged_rules"
  tar -C "$tmp/broken" -czf "$tmp/broken.tar.gz" ./content ./release.json
  if python3 "$installer" stage "$tmp/broken.tar.gz" "$(sha256sum "$tmp/broken.tar.gz" | cut -d ' ' -f 1)" "$tmp/bad-install" >/dev/null 2>&1; then echo 'Accepted corrupt inner artifact' >&2; exit 1; fi
  test ! -e "$tmp/bad-install/current"
  # The runtime, too, must stop when a declared indexed manifest is absent,
  # even if an otherwise valid legacy JSON happens to be available.
  rm "$tmp/broken/content/manifest.json"
  cp "$synthetic_oracle" "$tmp/broken/content/package.json"
  ln -s "$release/runtime" "$tmp/broken/runtime"
  status=0
  (cd "$tmp/broken" && timeout 8s bash "$release/deploy/start.sh") > "$tmp/broken-start.log" 2>&1 || status=$?
  [[ $status == 1 ]] || { echo 'Missing indexed manifest did not fail closed' >&2; exit 1; }
fi
match_id_from() {
  node -e 'const {matchId}=require(process.argv[1]); if (!/^[a-zA-Z0-9_-]+$/.test(matchId)) throw Error("Invalid test match"); console.log(matchId)' "$1"
}
match_signature() {
  local match_id signature
  match_id=$(match_id_from "$1")
  # SHA-256 over canonical jsonb text from the isolated PostgreSQL records.
  # Compare only durable engine state/evidence, not mutable leases/timestamps/timers.
  signature=$(psql -X "$DATABASE_URL" -Atc "
    SELECT concat_ws('|',m.commit_version,
      encode(sha256(convert_to(m.opening_snapshot::text,'UTF8')),'hex'),
      encode(sha256(convert_to(m.state_snapshot::text,'UTF8')),'hex'),
      c.num,c.hash,e.num,e.hash)
    FROM matches m
    CROSS JOIN LATERAL (
      SELECT count(*) AS num,encode(sha256(convert_to(jsonb_agg(
        jsonb_build_array(seat,command_id,normalized_intent,from_version,to_version,input_payload,receipt)
        ORDER BY from_version)::text,'UTF8')),'hex') AS hash
      FROM match_commands WHERE match_id=m.id
    ) c
    CROSS JOIN LATERAL (
      SELECT count(*) AS num,encode(sha256(convert_to(jsonb_agg(
        jsonb_build_array(commit_version,event_index,event) ORDER BY commit_version,event_index)::text,
        'UTF8')),'hex') AS hash
      FROM match_rule_events WHERE match_id=m.id
    ) e
    WHERE m.id='$match_id' AND c.num=m.commit_version AND c.num>=5 AND e.num>0")
  [[ -n $signature ]] || { echo 'Missing durable match evidence' >&2; exit 1; }
  printf '%s\n' "$signature"
}
assert_signature() {
  match_signature "$1" > "$tmp/current-signature"
  cmp "$2" "$tmp/current-signature"
  echo "Verified unchanged PG opening, state, commands, receipts and rule event SHA-256"
}
sample_memory() {
  local high
  grep -E 'Vm(Peak|HWM|RSS):' /proc/"$app_pid"/status
  high=$(awk '$1=="VmHWM:"{print $2}' /proc/"$app_pid"/status)
  [[ $high =~ ^[0-9]+$ && $high -le $((384 * 1024)) ]] || {
    echo 'Node process high-water RSS exceeded 384 MiB (not a systemd cgroup measurement)' >&2; exit 1;
  }
  if ((high > 320 * 1024)); then echo 'Node RSS exceeded the 320 MiB service soft threshold'; fi
}
start
node "$repo/scripts/release/client-smoke.mjs" before "$CORS_ORIGIN" "$version" "$oracle" "$tmp/state.json"
match_signature "$tmp/state.json" > "$tmp/real-midmatch.sha"
sample_memory
kill -TERM "$app_pid"; wait "$app_pid"; app_pid=''
# Adding an external 21,696-row browse artifact must not change a previously frozen match.
export OPD_BROWSE_INDEX="$tmp/synthetic-browse.json"
node --input-type=module - "$repo/scripts/release/synthetic-browse.mjs" "$OPD_BROWSE_INDEX" <<'JS'
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const { syntheticBrowseBytes } = await import(pathToFileURL(process.argv[2]));
writeFileSync(process.argv[3],syntheticBrowseBytes(),{flag:"wx"});
JS
start
node "$repo/scripts/release/client-smoke.mjs" after "$CORS_ORIGIN" "$version" "$oracle" "$tmp/state.json"
assert_signature "$tmp/state.json" "$tmp/real-midmatch.sha"
# Measure the extracted Node process at the same 192 MiB V8 limit as deploy/start.sh.
# This is neither PostgreSQL/Caddy RSS nor a systemd cgroup/whole-host measurement.
sample_memory

# Optional CI-only rehearsal. The generated large artifact is never uploaded.
if [[ $schema == 2 && -n ${OPD_SYNTHETIC_RULES:-} ]]; then
  kill -TERM "$app_pid"; wait "$app_pid"; app_pid=''
  synthetic=$(realpath "$OPD_SYNTHETIC_RULES")
  mkdir -p "$tmp/overlay/content"
  cp "$synthetic"/manifest.json "$synthetic"/*.sqlite "$tmp/overlay/content/"
  node --input-type=module - "$release/release.json" "$tmp/overlay" <<'JS'
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
const [base,dir]=process.argv.slice(2);
const prev=JSON.parse(readFileSync(base));
const raw=readFileSync(dir+"/content/manifest.json");
const m=JSON.parse(raw);
if (m.version !== "scale-synthetic-9378") throw Error("Expected a generated test-only rules artifact");
writeFileSync(dir+"/release.json",JSON.stringify({...prev,id:`opd-${prev.commit}-${m.version}-linux-x64`,contentVersion:m.version,packageSha256:m.packageSha256,rulesManifestSha256:createHash("sha256").update(raw).digest("hex"),rulesArtifactSha256:m.artifactSha256}));
JS
  # Same runtimes, different immutable rule artifacts, staged via the real installer.
  tar -C "$release" -czf "$tmp/scale.tar.gz" ./deploy ./runtime ./web ./LICENSE ./DEPLOY.md -C "$tmp/overlay" ./content ./release.json
  scale_rid=$(python3 "$installer" stage "$tmp/scale.tar.gz" "$(sha256sum "$tmp/scale.tar.gz" | cut -d ' ' -f 1)" "$root")
  python3 "$installer" activate "$scale_rid" "$root"
  (cd "$release/content" && sha256sum -- *) > "$tmp/scale-digests"
  echo "Temporary full synthetic release archive bytes: $(stat -c %s "$tmp/scale.tar.gz")"
  unset OPD_BROWSE_INDEX
  scale_version=scale-synthetic-9378
  start
  node "$repo/scripts/release/client-smoke.mjs" recover "$CORS_ORIGIN" "$scale_version" "$synthetic_oracle" "$tmp/state.json"
  assert_signature "$tmp/state.json" "$tmp/real-midmatch.sha"
  node "$repo/scripts/release/client-smoke.mjs" scale "$CORS_ORIGIN" "$scale_version" "$synthetic_oracle" "$tmp/scale-state.json"
  read -r match_id cloned_print < <(node -e 'const {matchId,clonedPrintId}=require(process.argv[1]); if (!/^[a-zA-Z0-9_-]+$/.test(matchId) || !Number.isSafeInteger(clonedPrintId)) throw Error("Invalid test match"); console.log(matchId,clonedPrintId)' "$tmp/scale-state.json")
  # Inspect only our disposable database: prove a generated definition and actual
  # committed commands were frozen for the expanded-only match.
  frozen=$(psql "$DATABASE_URL" -Atc "SELECT count(*) FROM matches WHERE id='$match_id' AND content_version='$scale_version' AND format='expanded' AND opening_snapshot #> '{config,content,prints}' ? '$cloned_print' AND (SELECT count(*) FROM match_commands WHERE match_id='$match_id') >= 5")
  [[ $frozen == 1 ]] || { echo 'Synthetic match not durably frozen' >&2; exit 1; }
  match_signature "$tmp/scale-state.json" > "$tmp/scale-midmatch.sha"
  sample_memory
  kill -TERM "$app_pid"; wait "$app_pid"; app_pid=''
  # Same large archive, new process; both matches recover their commands and projections.
  start
  node "$repo/scripts/release/client-smoke.mjs" recover "$CORS_ORIGIN" "$scale_version" "$synthetic_oracle" "$tmp/scale-state.json"
  assert_signature "$tmp/scale-state.json" "$tmp/scale-midmatch.sha"
  assert_signature "$tmp/state.json" "$tmp/real-midmatch.sha"
  node "$repo/scripts/release/client-smoke.mjs" finish "$CORS_ORIGIN" "$scale_version" "$synthetic_oracle" "$tmp/state.json"
  match_signature "$tmp/state.json" > "$tmp/real-terminal.sha"
  sample_memory
  kill -TERM "$app_pid"; wait "$app_pid"; app_pid=''
  (cd "$release/content" && sha256sum --check "$tmp/scale-digests")
  python3 "$installer" activate "$rid" "$root"
  start
  # The generated print and expanded profile do not exist in the rolled-back catalog.
  # Recovery still succeeds from the immutable PG opening; the verified replay survives.
  assert_signature "$tmp/scale-state.json" "$tmp/scale-midmatch.sha"
  node "$repo/scripts/release/client-smoke.mjs" finish "$CORS_ORIGIN" "$version" "$oracle" "$tmp/scale-state.json"
  match_signature "$tmp/scale-state.json" > "$tmp/scale-terminal.sha"
  node "$repo/scripts/release/client-smoke.mjs" replay "$CORS_ORIGIN" "$version" "$oracle" "$tmp/state.json"
  assert_signature "$tmp/state.json" "$tmp/real-terminal.sha"
  kill -TERM "$app_pid"; wait "$app_pid"; app_pid=''
  start
  node "$repo/scripts/release/client-smoke.mjs" replay "$CORS_ORIGIN" "$version" "$oracle" "$tmp/scale-state.json"
  assert_signature "$tmp/scale-state.json" "$tmp/scale-terminal.sha"
else
  node "$repo/scripts/release/client-smoke.mjs" finish "$CORS_ORIGIN" "$version" "$oracle" "$tmp/state.json"
fi
(cd "$release/content" && sha256sum --check "$tmp/original-digests")
