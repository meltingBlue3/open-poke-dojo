import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { build } from "esbuild";
import { readReviewedMatrixLeadCounts } from "../tools/card-import/dist/index.js";

const root = resolve(import.meta.dirname, "..");
const reference = join(root, "docs/specs/battle-rules/data/09-rule-coverage.json");
async function main() {
  const { values, tokens } = parseArgs({
    options: { "out-dir": { type: "string" } },
    tokens: true,
  });
  if (tokens.length !== 1 || !values["out-dir"]?.trim())
    throw Error("Expected --out-dir NEW_DIRECTORY");
  const dest = resolve(values["out-dir"]);
  readReviewedMatrixLeadCounts(reference);
  // New directory only. Do not replace an existing local report or bundle.
  mkdirSync(dest);
  await build({
    absWorkingDir: root,
    entryPoints: ["tools/card-content/dist/recipe-coverage-cli.js"],
    outfile: join(dest, "card-recipes-coverage.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    legalComments: "inline",
    sourcemap: false,
  });
  console.log("Portable recipe coverage bundle created.");
}

main().catch(() => {
  console.error("Could not build recipe coverage bundle. Supply a new directory after pnpm build.");
  process.exitCode = 1;
});
