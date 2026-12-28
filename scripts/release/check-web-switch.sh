#!/usr/bin/env bash
# Run against the disposable smoke installation with Caddy up and the app stopped.
set -euo pipefail
installer=$1 root=$2 rid=$3
get() {
  curl --noproxy '*' --cacert "$OPD_TLS_CERT" -fsS --max-time 5 "$CORS_ORIGIN$1" "${@:2}"
}
index=$root/current/web/index.html
grep -Eq 'src="/assets/[^"]+\.js"' "$index"
grep -Eq 'href="/assets/[^"]+\.css"' "$index"
etag=$(get / -I | tr -d '\r' | awk 'tolower($1)=="etag:" {print $2}')
next=opd-0000000000000000000000000000000000000000-smoke-linux-x64
fixture=$root/releases/$next
mkdir -p "$fixture/web/assets"
printf '{"id":"%s"}' "$next" > "$fixture/release.json"
# Release archives normalize mtimes. Equal-sized HTML may also share an ETag.
printf '<script src="/assets/next.js"></script>' > "$fixture/web/index.html"
truncate -r "$index" "$fixture/web/index.html"
touch -r "$index" "$fixture/web/index.html"
printf 'next' > "$fixture/web/assets/next.js"
python3 "$installer" activate "$next" "$root"
# A cached entrypoint may import lazy chunks absent from the HTML.
old=$root/releases/$rid/web
find "$old/assets" -type f -print0 | while IFS= read -r -d '' file; do
  get "${file#"$old"}" | cmp - "$file"
done
for path in / /practice/example; do
  get "$path" -H "If-None-Match: $etag" | cmp - "$index"
  get "$path" -H 'If-Modified-Since: Thu, 31 Dec 2099 00:00:00 GMT' | cmp - "$index"
  get "$path" -I | grep -i '^cache-control: .*no-cache'
done
python3 "$installer" activate "$rid" "$root"
test "$(get /assets/next.js)" = next
get / | cmp - "$index"
test "$(get /assets/missing.js -o /dev/null -w '%{http_code}' --no-fail)" = 404
