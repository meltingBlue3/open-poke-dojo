import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { LEGACY_COMPLEXITY_LIMITS, LEGACY_HARDCODED_UI_FILES } from "./eslint-legacy-limits.mjs";

import { checkFrozenContentPackages } from "./check-frozen-content-packages.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const MAX_DTS_BYTES = 80 * 1024;
const errors = [];

function walkFiles(dir, suffix, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, suffix, out);
    else if (entry.name.endsWith(suffix)) out.push(full);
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
    for (const file of walkFiles(distDir, ".d.ts")) {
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
if (LEGACY_HARDCODED_UI_FILES.length) {
  errors.push("UI hardcoding exemptions are frozen at zero.");
}

// 4. Reject new compiled packages, bloated or missing historical fixtures.
const frozen = checkFrozenContentPackages(path.join(ROOT, "content", "packages"));
errors.push(...frozen.errors);

// 5. Freeze the legacy global sheets; put new styles in component *.module.css files.
const globalCssLimits = [
  { rel: "apps/web/src/screens/battle.css", lines: 4303, bytes: 91500 },
  { rel: "apps/web/src/client.css", lines: 2760, bytes: 51239 },
];
for (const { rel, lines, bytes } of globalCssLimits) {
  // Compare the Git LF representation regardless of checkout line endings.
  const css = fs.readFileSync(path.join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");
  const lineCount =
    (css.match(/\n/gu)?.length ?? 0) + Number(css.length > 0 && !css.endsWith("\n"));
  const byteCount = Buffer.byteLength(css);
  if (lineCount > lines || byteCount > bytes)
    errors.push(
      `Frozen CSS grew: ${rel}: ${lineCount}/${lines} lines, ${byteCount}/${bytes} bytes. Use component *.module.css files.`,
    );
}

// 6. Engine Surface Ratchet. Count runtime prototype members, including TS
// protected members (publicly accessible in emitted JS), and accessors without
// invoking them. Shadowed members are counted once, getters/setters separately.
// The exhaustive registry has a compile-time check against EffectNode["kind"].
const surfaceLimits = {
  mutationMembers: 156,
  effectKinds: 94,
  // M6.2 reviewed baseline: split advanced.ts into four invariant modules and
  // separate the hot transition from the offline evidence and recovery paths.
  sourceFiles: 93,
  sourceLines: 13814,
};
function countMutationMembers(prototype) {
  const seen = new Set();
  let count = 0;
  for (let p = prototype; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
    for (const key of Reflect.ownKeys(p)) {
      if (key === "constructor" || seen.has(key)) continue;
      seen.add(key);
      const descriptor = Object.getOwnPropertyDescriptor(p, key);
      count += Number(typeof descriptor.value === "function");
      count += Number(typeof descriptor.get === "function");
      count += Number(typeof descriptor.set === "function");
    }
  }
  return count;
}

const engine = path.join(ROOT, "packages", "engine");
const sourceFiles = walkFiles(path.join(engine, "src"), ".ts");
const sourceLines = sourceFiles.reduce((count, file) => {
  const text = fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  return (
    count + (text.match(/\n/gu)?.length ?? 0) + Number(text.length > 0 && !text.endsWith("\n"))
  );
}, 0);

let surface;
try {
  const { Mutation } = await import(
    pathToFileURL(path.join(engine, "dist/effects/mutate.js")).href
  );
  const { EFFECT_NODE_KINDS } = await import(
    pathToFileURL(path.join(engine, "dist/effects/handlers/registry.js")).href
  );
  surface = {
    mutationMembers: countMutationMembers(Mutation.prototype),
    effectKinds: EFFECT_NODE_KINDS.length,
    sourceFiles: sourceFiles.length,
    sourceLines,
  };
  for (const [metric, count] of Object.entries(surface)) {
    if (count > surfaceLimits[metric])
      errors.push(`Engine Surface Ratchet grew: ${metric}: ${count}/${surfaceLimits[metric]}.`);
  }
  console.log(
    "Engine Surface Ratchet: " +
      Object.entries(surface)
        .map(([metric, count]) => `${metric}=${count}/${surfaceLimits[metric]}`)
        .join(", "),
  );
} catch (error) {
  errors.push(
    `Engine Surface Ratchet could not load the engine build. Run pnpm build first: ${error.message}`,
  );
}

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
  } legacy UI hardcoding entries, ${frozen.checked} frozen content packages checked, ${globalCssLimits.length} frozen global CSS files checked.`,
);
