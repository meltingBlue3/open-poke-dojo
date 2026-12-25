// Adapter for the exact offline writer and production reader, not a reimplementation.
// Import the compiler only in its isolated build process, never into the measured reader.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

export async function prepare({ legacyPath, directory, tier }) {
  const { buildIndexedPackage } = await import("../../tools/card-content/dist/indexed-build.js");
  const source = JSON.parse(readFileSync(legacyPath, "utf8"));
  const out = join(directory, tier + "-indexed");
  await buildIndexedPackage(source, out);
  const manifest = JSON.parse(readFileSync(join(out, "manifest.json")));
  return {
    bytes:
      statSync(join(out, manifest.artifactFile)).size + statSync(join(out, "manifest.json")).size,
    manifestBytes: statSync(join(out, "manifest.json")).size,
    artifactBytes: statSync(join(out, manifest.artifactFile)).size,
    gzipBytes:
      gzipSync(readFileSync(join(out, manifest.artifactFile)), { level: 6 }).length +
      gzipSync(readFileSync(join(out, "manifest.json")), { level: 6 }).length,
    packageSha256: manifest.packageSha256,
  };
}

export async function open({ directory, tier, sha256 }) {
  const { openIndexedProvider } = await import("../../apps/server/dist/indexed-content.js");
  const { requireProfile } = await import("../../apps/server/dist/content.js");
  const provider = openIndexedProvider(join(directory, tier + "-indexed", "manifest.json"));
  if (provider.digest !== sha256) throw Error("Indexed package identity mismatch");
  return {
    provider: {
      presets: provider.presets,
      version: provider.catalog.contentVersion,
      formats: provider.catalog.formats,
      formatMeta: provider.catalog.formatMeta,
      accessProfile(format) {
        const profile = requireProfile(provider, format);
        return {
          ...profile,
          ids: function* () {
            for (const item of profile.summaries()) yield item.printId;
          },
        };
      },
      resolveProfile(format, ids) {
        const profile = requireProfile(provider, format);
        return { content: profile.contentFor(ids), rules: profile.rules };
      },
    },
    close: () => provider.close(),
  };
}
