import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { pathToFileURL } from "node:url";
import { LEGACY_COMPLEXITY_LIMITS, LEGACY_HARDCODED_UI_FILES } from "./eslint-legacy-limits.mjs";

import { runtimeCycles } from "./engine-dependencies.mjs";
import { checkFrozenContentPackages } from "./check-frozen-content-packages.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const MAX_DTS_BYTES = 60 * 1024;

export const FORBIDDEN_BEHAVIOR_NAME_RE = /^(?:m\d+|w\d+)|wave\d+/iu;

export const GLOBAL_CSS_ROOTS = Object.freeze(["apps/web/src", "packages/ui/src"]);
export const EXEMPT_GLOBAL_CSS = new Set(["apps/web/src/index.css"]);
export const GLOBAL_CSS_LIMITS = Object.freeze([
  { rel: "apps/web/src/client.css", lines: 2749, bytes: 51102 },
  { rel: "apps/web/src/components/battle/battleBoardPolish.css", lines: 574, bytes: 13136 },
  { rel: "apps/web/src/components/battle/battleInspector.css", lines: 217, bytes: 4935 },
  { rel: "apps/web/src/components/battle/battlePrompts.css", lines: 219, bytes: 5001 },
  { rel: "apps/web/src/components/builder/deckWorkbench.css", lines: 1240, bytes: 21172 },
  { rel: "apps/web/src/components/catalogBrowse.css", lines: 653, bytes: 12006 },
  { rel: "apps/web/src/components/format-picker.css", lines: 138, bytes: 2574 },
  { rel: "apps/web/src/components/friends/friendsWorkbench.css", lines: 525, bytes: 9028 },
  { rel: "apps/web/src/components/lobby/lobbyWorkbench.css", lines: 959, bytes: 16781 },
  { rel: "apps/web/src/components/prematch/prematch.css", lines: 783, bytes: 15253 },
  { rel: "apps/web/src/components/profile/profileWorkbench.css", lines: 1270, bytes: 23035 },
  { rel: "apps/web/src/components/result/resultScreen.css", lines: 405, bytes: 7383 },
  { rel: "apps/web/src/components/shell/clientCore.css", lines: 978, bytes: 17454 },
  { rel: "apps/web/src/screens/battle.css", lines: 4303, bytes: 91500 },
  { rel: "packages/ui/src/tokens.css", lines: 733, bytes: 15896 },
]);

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

export function checkBehaviorFileNames(root = ROOT) {
  const behaviorsDir = path.join(root, "packages", "rules", "src", "behaviors");
  const files = walkFiles(behaviorsDir, ".ts");
  const errors = [];
  for (const file of files) {
    const relFromBehaviors = path.relative(behaviorsDir, file).replaceAll("\\", "/");
    const rel = path.relative(root, file).replaceAll("\\", "/");
    if (relFromBehaviors.split("/").some((segment) => FORBIDDEN_BEHAVIOR_NAME_RE.test(segment))) {
      errors.push(
        `Milestone/wave behavior filename is forbidden: ${rel}. Place scripts in domain-named modules under packages/rules/src/behaviors/.`,
      );
    }
  }
  return { checked: files.length, errors };
}

export function checkGlobalCss(
  root = ROOT,
  limits = GLOBAL_CSS_LIMITS,
  roots = GLOBAL_CSS_ROOTS,
  exempt = EXEMPT_GLOBAL_CSS,
) {
  const limitByRel = new Map(limits.map((entry) => [entry.rel, entry]));
  const seen = new Set();
  const errors = [];
  for (const relRoot of roots) {
    for (const file of walkFiles(path.join(root, relRoot), ".css")) {
      const rel = path.relative(root, file).replaceAll("\\", "/");
      if (rel.endsWith(".module.css") || exempt.has(rel)) continue;
      const limit = limitByRel.get(rel);
      if (!limit) {
        errors.push(
          `Forbidden new non-module CSS file: ${rel}. Put new styles in component *.module.css files.`,
        );
        continue;
      }
      seen.add(rel);
      // Compare the Git LF representation regardless of checkout line endings.
      const css = fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
      const lineCount =
        (css.match(/\n/gu)?.length ?? 0) + Number(css.length > 0 && !css.endsWith("\n"));
      const byteCount = Buffer.byteLength(css);
      if (lineCount > limit.lines || byteCount > limit.bytes) {
        errors.push(
          `Frozen CSS grew: ${rel}: ${lineCount}/${limit.lines} lines, ${byteCount}/${limit.bytes} bytes. Use component *.module.css files.`,
        );
      }
    }
  }
  for (const { rel } of limits) {
    if (!seen.has(rel)) {
      errors.push(
        `Stale frozen CSS entry (file removed): ${rel}. Remove it from GLOBAL_CSS_LIMITS.`,
      );
    }
  }
  return { checked: seen.size, errors };
}

function attackFieldCount(modulePath) {
  // Include inherited properties, whether the public type is an interface or a type alias.
  const program = ts.createProgram([modulePath], {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.NodeNext,
  });
  const file = program.getSourceFile(modulePath);
  const checker = program.getTypeChecker();
  const module = file && checker.getSymbolAtLocation(file);
  const slot =
    module && checker.getExportsOfModule(module).find((s) => s.name === "AttackSlotDefinition");
  const type = slot && checker.getDeclaredTypeOfSymbol(slot);
  if (!type || !type.getProperties().length || type.getStringIndexType())
    throw Error("Cannot count AttackSlotDefinition fields");
  const variants = type.isUnion() ? type.types : [type];
  return new Set(variants.flatMap((t) => t.getProperties().map((p) => p.name))).size;
}

async function runHealthCheck() {
  const errors = [];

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
    if (rel.startsWith("packages/engine/")) {
      errors.push(`Engine complexity exemptions are frozen at zero: ${rel}`);
    }
  }
  if (LEGACY_HARDCODED_UI_FILES.length) {
    errors.push("UI hardcoding exemptions are frozen at zero.");
  }

  // 4. Reject new compiled packages, bloated or missing historical fixtures.
  const frozen = checkFrozenContentPackages(path.join(ROOT, "content", "packages"));
  errors.push(...frozen.errors);

  // 5. Reject milestone/wave filenames under packages/rules/src/behaviors/.
  const behaviors = checkBehaviorFileNames(ROOT);
  errors.push(...behaviors.errors);

  // 6. Freeze all legacy global sheets and reject any new non-*.module.css files.
  const globalCss = checkGlobalCss(ROOT);
  errors.push(...globalCss.errors);

  // 7. Engine Surface Ratchet. Runtime dependencies must form a DAG.
  // The exhaustive registry has a compile-time check against EffectNode["kind"].
  const surfaceLimits = {
    effectKinds: 34,
    attackFields: 20,
    // M6.4 review: CardScript SDK (hooks, ops, prompt, actions, active) + 34-node core DSL.
    sourceFiles: 104,
    // M7.20 measured 15154 + 159 = 15313. Use the 4 spare lines, raising 15158 by 155.
    // +18 separate the entry cursor from committed entity usage and validate both on restore.
    // +32 trace applied D5 reductions and detach after the A4/A5 damage batch, including zero.
    //  +2 skip stadium defenses on piercing hits regardless of the stadium owner's seat.
    // +16 sum live C1 poison adjustments with safe integer checks before placing counters.
    // +87 order Z responses by seat, preserve source identity and validate resumed branches.
    //  +4 return intact groups to the deck bottom before a single explicit shuffle.
    // M7.21 approved measured delta: 15313 + 505. No new files, effect kinds or attack fields.
    // +124 script bindings, queries, RuleOps, prompt filtering and validation.
    // +167 L0 transactions and handlers, including execution evidence and scoped prize coins.
    // +214 cost matching, borrowing, legality, modifiers, history, projection and invariants.
    // +9 M7.21.1 bench copy predicate, validation and matching.
    sourceLines: 15827,
  };

  const engine = path.join(ROOT, "packages", "engine");
  const src = path.join(engine, "src");
  const sourceFiles = walkFiles(src, ".ts");
  const sourceLines = sourceFiles.reduce((count, file) => {
    const text = fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
    return (
      count + (text.match(/\n/gu)?.length ?? 0) + Number(text.length > 0 && !text.endsWith("\n"))
    );
  }, 0);

  let surface;
  try {
    const dist = path.join(engine, "dist");
    const modules = new Map(
      walkFiles(dist, ".js").map((file) => [
        path.relative(dist, file).replaceAll("\\", "/"),
        fs.readFileSync(file, "utf8"),
      ]),
    );
    // Include even modules the main entry does not import. An incomplete build cannot prove acyclicity.
    for (const file of sourceFiles) {
      if (file.endsWith(".d.ts")) continue;
      const expected = path.relative(src, file).replaceAll("\\", "/").replace(/\.ts$/u, ".js");
      if (!modules.has(expected)) throw Error("Missing engine output: " + expected);
    }
    const cycles = runtimeCycles(modules);
    console.log(
      "Engine runtime graph: " + cycles.length + " SCC, " + cycles.flat().length + " cyclic edges.",
    );
    for (const edges of cycles) errors.push("Engine runtime cycle: " + edges.join(", "));
    const { EFFECT_NODE_KINDS } = await import(
      pathToFileURL(path.join(engine, "dist/effects/handlers/registry.js")).href
    );
    surface = {
      effectKinds: EFFECT_NODE_KINDS.length,
      attackFields: attackFieldCount(path.join(src, "domain/content.ts")),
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
    } legacy UI hardcoding entries, ${frozen.checked} frozen content packages checked, ${
      behaviors.checked
    } behavior modules checked, ${globalCss.checked} frozen global CSS files checked.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runHealthCheck();
}
