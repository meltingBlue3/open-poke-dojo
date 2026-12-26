import { execFileSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");

export const PROTECTED_CORE_PREFIXES = Object.freeze([
  "packages/engine/",
  "packages/cards/",
  "packages/protocol/",
  "packages/database/",
  "packages/ui/",
  "apps/web/",
  "apps/server/",
]);

export const ALLOWED_CARD_PR_PREFIXES = Object.freeze([
  "content/source/",
  "packages/rules/",
  "docs/",
]);

export function checkCardIsolation(changedPaths) {
  const normalized = changedPaths
    .map((p) => p.trim().replaceAll("\\", "/"))
    .filter((p) => p.length > 0);
  const errors = [];
  if (!normalized.length) {
    errors.push("No changed files detected in diff range.");
    return { ok: false, checked: 0, errors };
  }
  for (const file of normalized) {
    const coreHit = PROTECTED_CORE_PREFIXES.find((prefix) => file.startsWith(prefix));
    if (coreHit) {
      errors.push(
        `Card-only isolation violation: '${file}' touches protected core directory '${coreHit}'. Promote shared primitives in a dedicated engine PR instead.`,
      );
      continue;
    }
    if (!ALLOWED_CARD_PR_PREFIXES.some((prefix) => file.startsWith(prefix))) {
      errors.push(
        `Card-only isolation violation: '${file}' is outside allowed card/rule/docs paths (${ALLOWED_CARD_PR_PREFIXES.join(", ")}).`,
      );
    }
  }
  return { ok: errors.length === 0, checked: normalized.length, errors };
}

export function gitChangedPaths(range = "HEAD~1..HEAD", cwd = ROOT) {
  const stdout = execFileSync("git", ["diff", "--name-only", range], {
    cwd,
    encoding: "utf8",
  });
  return stdout.split(/\r?\n/u).filter(Boolean);
}

function parseCli(argv) {
  let range = "HEAD~1..HEAD";
  const explicitPaths = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--range") {
      range = argv[++i] ?? "";
      if (!range) throw Error("Missing value for --range");
    } else if (arg === "--path") {
      const p = argv[++i] ?? "";
      if (!p) throw Error("Missing value for --path");
      explicitPaths.push(p);
    } else {
      throw Error(`Unknown option: ${arg}`);
    }
  }
  return { range, explicitPaths };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { range, explicitPaths } = parseCli(process.argv.slice(2));
  const files = explicitPaths.length ? explicitPaths : gitChangedPaths(range);
  const report = checkCardIsolation(files);
  if (!report.ok) {
    console.error("Card isolation check failed:");
    for (const err of report.errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  console.log(
    `Card isolation OK: ${report.checked} file(s) strictly confined to card content, rules, and docs.`,
  );
}
