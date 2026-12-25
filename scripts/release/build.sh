#!/usr/bin/env bash
# Run from the repository root. Build only a clean archive of HEAD, never local art/.env files.
set -euo pipefail
umask 022
export LC_ALL=C
[[ $(uname -sm) == 'Linux x86_64' ]] || { echo "Requires Linux x86_64" >&2; exit 1; }
root=$(git rev-parse --show-toplevel)
cd "$root"
commit=$(git rev-parse HEAD)
source_version=$(git show "$commit:content/source/release.json" | node -e 'const {version}=JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (typeof version !== "string") throw Error("Missing source version"); process.stdout.write(version)')
version=${1:-$source_version}
[[ $source_version =~ ^[a-z0-9][a-z0-9.-]{0,63}$ && $version =~ ^[a-z0-9][a-z0-9.-]{0,63}$ ]] || { echo "Invalid content version" >&2; exit 1; }
id=opd-$commit-$version-linux-x64
if [[ $version == "$source_version" ]]; then
  content_mode=source
  git cat-file -e "$commit:content/source/authoring.lock.json"
else
  content_mode=frozen
  git cat-file -e "$commit:content/packages/$version.json"
fi
out=$(realpath -m "${2:-artifacts/linux-release}")
[[ ! -e $out/$id.tar.gz && ! -e $out/$id.tar.gz.sha256 ]] || { echo "Use a fresh output directory" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/source" "$tmp/bundle"
git archive "$commit" | tar -x -C "$tmp/source"
cd "$tmp/source"
[[ $(node -p process.versions.node) == "$(cat deploy/linux/node-version)" && $(pnpm --version) == 10.34.5 ]] || {
  echo "Use the exact Node version in deploy/linux/node-version and pnpm 10.34.5" >&2; exit 1;
}
# Always build the Web app with same-origin routes, without Turbo's cached environment.
pnpm install --frozen-lockfile
VITE_API_BASE_URL='' VITE_CARD_ART_BASE_URL='' VITE_CARD_ART_ROOT=/card-art pnpm -r run build
bundle=$tmp/bundle
runtime=$bundle/runtime
mkdir -p "$runtime" "$bundle/deploy"
if [[ $content_mode == source ]]; then
  # The reviewed authoring source is the Git SSoT. The indexed compiler checks its lock
  # and complete input without constructing a bounded monolithic runtime JSON package.
  node tools/card-content/dist/cli.js build-indexed --input content/source --out "$bundle/content"
  if [[ -n ${OPD_SYNTHETIC_RULES:-} ]]; then
    [[ $OPD_SYNTHETIC_RULES == /* ]] || { echo "Choose an absolute test fixture directory outside artifacts" >&2; exit 1; }
    synthetic_out=$(realpath -m "$OPD_SYNTHETIC_RULES")
    [[ $synthetic_out != "$out" && $synthetic_out != "$out"/* && ! -e $synthetic_out ]] || { echo "Choose a fresh test fixture directory outside artifacts" >&2; exit 1; }
    node scripts/release/synthetic-rules.mjs "$synthetic_out"
  fi
else
  # Explicit historical frozen fixtures retain their original strict JSON entry.
  pkg=content/packages/$version.json
  node tools/card-content/dist/cli.js check --input "$pkg"
  mkdir "$bundle/content"
  cp "$pkg" "$bundle/content/package.json"
fi
cp -R apps/web/dist "$bundle/web"
cp LICENSE "$bundle/"
cp deploy/linux/{Caddyfile,opd-test.service,opd-test.env.example,start.sh,check-art.mjs} "$bundle/deploy/"
cp docs/how-to/deploy-linux-test.md "$bundle/DEPLOY.md"
cp package.json pnpm-lock.yaml pnpm-workspace.yaml "$runtime/"
# Keep workspace dependencies at their real paths with pnpm's relative links. No compiler or
# dependency installation is needed on the target. Freeze against the original manifests.
pnpm --filter @open-poke-dojo/server... list --depth -1 --json > "$tmp/workspaces.json"
node --input-type=module - "$tmp/workspaces.json" "$runtime" <<'JS'
import { readFileSync, mkdirSync, copyFileSync, cpSync } from "node:fs";
import { relative, join } from "node:path";
const [list, destination] = process.argv.slice(2);
for (const item of JSON.parse(readFileSync(list))) {
  const dir = relative(process.cwd(), item.path);
  if (!/^(apps|packages|tools)\/[a-z-]+$/.test(dir)) throw Error("Unexpected workspace path");
  const target = join(destination, dir);
  mkdirSync(target, { recursive: true });
  copyFileSync(join(dir, "package.json"), join(target, "package.json"));
  cpSync(join(dir, "dist"), join(target, "dist"), { recursive:true, filter: p => !/\.(map|ts)$/.test(p) });
}
JS
cp -R packages/database/drizzle "$runtime/packages/database/"
(cd "$runtime" && pnpm install --prod --offline --ignore-scripts --frozen-lockfile --config.hoist=false)
# Generated installer metadata/bin shims can contain local store paths and timestamps.
find "$runtime" -type d -name .bin -prune -exec rm -rf -- {} +
rm -f -- "$runtime/node_modules/.modules.yaml" "$runtime/node_modules/.pnpm-workspace-state-v1.json"
while IFS= read -r -d '' link; do
  [[ $(readlink "$link") != /* && $(realpath -e "$link") == "$runtime/"* ]] || { echo "Non-portable dependency link" >&2; exit 1; }
done < <(find "$runtime" -type l -print0)
# Only the indexed compiler artifact, never a raw source/cleaning DB, may be included.
rules=none
if [[ $content_mode == source ]]; then
  rules=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1])).artifactFile' "$bundle/content/manifest.json")
  [[ $rules =~ ^[a-f0-9]{64}\.sqlite$ && -f $bundle/content/$rules ]] || { echo "Invalid compiled rules filename" >&2; exit 1; }
fi
if find "$bundle" \( -name .env -o -name .git -o \( -name '*.sqlite*' ! -path "$bundle/content/$rules" \) -o -name '*.webp' -o -name card-art \) -print -quit | grep -q .; then
  echo "Unexpected private input or art in release" >&2; exit 1
fi
node --input-type=module - "$bundle" "$id" "$commit" "$version" "$content_mode" <<'JS'
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
const [dir,id,commit,contentVersion,mode]=process.argv.slice(2);
const source = mode === "source";
const content=readFileSync(dir+"/content/" + (source ? "manifest.json" : "package.json"));
const parsed=JSON.parse(content);
if (parsed.version !== contentVersion) throw Error("Package version differs from filename");
const sha256=data=>createHash("sha256").update(data).digest("hex");
const integrity = source
  ? {schema:2,rulesManifestSha256:sha256(content),rulesArtifactSha256:parsed.artifactSha256,packageSha256:parsed.packageSha256}
  : {schema:1,contentFileSha256:sha256(content)};
writeFileSync(dir+"/release.json", JSON.stringify({...integrity,id,commit,contentVersion,lockfileSha256:sha256(readFileSync("pnpm-lock.yaml")),node:process.versions.node,pnpm:"10.34.5",platform:"linux-x64"},null,2)+"\n");
JS
mkdir -p "$out"
archive=$id.tar.gz
tar -C "$bundle" --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --hard-dereference --mode='u+rwX,go+rX,go-w' -cf - . | gzip -n > "$tmp/$archive"
(cd "$tmp" && sha256sum "$archive" > "$archive.sha256")
cp "$tmp/$archive" "$tmp/$archive.sha256" "$out/"
cp deploy/linux/install.py "$out/install.py"
cat "$tmp/$archive.sha256"
