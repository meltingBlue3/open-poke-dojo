import fs from "node:fs";
import path from "node:path";
import { LEGACY_COMPLEXITY_LIMITS, LEGACY_HARDCODED_UI_FILES } from "./eslint-legacy-limits.mjs";

import { checkFrozenContentPackages } from "./check-frozen-content-packages.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const MAX_DTS_BYTES = 80 * 1024;
const errors = [];

function walkDts(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkDts(full, out);
    else if (entry.name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

// 1. Check emitted .d.ts sizes across workspace packages/apps/tools.
const dtsFiles = [];
for (const group of ["packages", "apps", "tools"]) {
  const groupDir = path.join(ROOT, group);
  if (!fs.existsSync(groupDir)) continue;
  for (const pkg of fs.readdirSync(groupDir)) {
    const distDir = path.join(groupDir, pkg, "dist");
    for (const file of walkDts(distDir)) {
      const size = fs.statSync(file).size;
      const rel = path.relative(ROOT, file).replaceAll("\\", "/");
      dtsFiles.push({ rel, size });
      if (size > MAX_DTS_BYTES) {
        errors.push(
          `Declaration bloat: ${rel} is ${(size / 1024).toFixed(1)} KB (limit: ${MAX_DTS_BYTES / 1024} KB). Annotate exported Zod schemas or return types explicitly.`,
        );
      }
    }
  }
}

// 2. Reject stale apps/web/dist-* rehearsal/verification folders.
const webDir = path.join(ROOT, "apps", "web");
if (fs.existsSync(webDir)) {
  for (const entry of fs.readdirSync(webDir, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith("dist-")) {
      errors.push(`Stale build directory detected: apps/web/${entry.name}`);
    }
  }
}

// 3. Ensure ratchet allowlists contain no dead paths.
for (const rel of Object.keys(LEGACY_COMPLEXITY_LIMITS)) {
  if (!fs.existsSync(path.join(ROOT, rel))) {
    errors.push(`Stale entry in scripts/eslint-legacy-limits.mjs (file removed): ${rel}`);
  }
}
for (const rel of LEGACY_HARDCODED_UI_FILES) {
  if (!fs.existsSync(path.join(ROOT, rel))) {
    errors.push(`Stale UI allowlist entry in scripts/eslint-legacy-limits.mjs: ${rel}`);
  }
}

// 4. Reject new compiled packages, bloated or missing historical fixtures.
const frozen = checkFrozenContentPackages(path.join(ROOT, "content", "packages"));
errors.push(...frozen.errors);

dtsFiles.sort((a, b) => b.size - a.size);
const largest = dtsFiles[0];

if (errors.length > 0) {
  console.error("Code health check failed:");
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log(
  `Code health OK: ${dtsFiles.length} .d.ts files checked (max: ${
    largest ? `${largest.rel} ${(largest.size / 1024).toFixed(1)} KB` : "none"
  }), ${Object.keys(LEGACY_COMPLEXITY_LIMITS).length} legacy complexity ratchet entries, ${
    LEGACY_HARDCODED_UI_FILES.length
  } legacy UI hardcoding entries, ${frozen.checked} frozen content packages checked.`,
);
