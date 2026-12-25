import { parseArgs } from "node:util";
import { readConfirmedSource, readReviewedMatrixLeadCounts } from "@open-poke-dojo/card-import";
import { recipeCoverage } from "./recipe-coverage.js";
import { rawRecipeCoverageDiagnostic } from "./recipe-coverage-diagnostic.js";

const usage = `card-recipes-coverage --store STORE --confirmed-batch ID --manifest-sha256 DIGEST --matrix FILE
card-recipes-coverage --matrix FILE --matrix-only
card-recipes-coverage --matrix FILE --raw-sqlite FROZEN_FILE`;
function parse(args: string[]) {
  const string = { type: "string" } as const;
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      store: string,
      "confirmed-batch": string,
      "manifest-sha256": string,
      matrix: string,
      "matrix-only": { type: "boolean" },
      "raw-sqlite": string,
    },
  });
  if (tokens.length !== Object.keys(values).length) throw Error("Duplicate option");
  const matrix = values.matrix?.trim();
  if (!matrix) throw Error("Missing matrix");
  if (values["matrix-only"] && tokens.length === 2) return { mode: "matrix" as const, matrix };
  const raw = values["raw-sqlite"]?.trim();
  if (raw && tokens.length === 2) return { mode: "raw" as const, matrix, raw };
  const { store, "confirmed-batch": batch, "manifest-sha256": digest } = values;
  if (!store?.trim() || !batch || !digest || tokens.length !== 4)
    throw Error("Missing confirmation");
  return { mode: "confirmed" as const, matrix, store, batch, digest };
}
function main(args: string[]) {
  if (args.length === 1 && args[0] === "--help") return console.log(usage);
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(args);
  } catch {
    console.error("Invalid coverage arguments. See --help.");
    process.exitCode = 1;
    return;
  }
  try {
    const result =
      parsed.mode === "confirmed"
        ? recipeCoverage(
            readConfirmedSource(parsed.store, parsed.batch, parsed.digest),
            parsed.matrix,
          )
        : parsed.mode === "raw"
          ? rawRecipeCoverageDiagnostic(parsed.raw, parsed.matrix)
          : readReviewedMatrixLeadCounts(parsed.matrix);
    console.log(JSON.stringify(result));
  } catch {
    // Never expose private filesystem paths, source rows or archival diagnostics,
    // including on parse/SQLite/manifest errors. No partial stdout report.
    console.error(
      "Coverage failed: source, confirmation or reviewed matrix could not be verified.",
    );
    process.exitCode = 1;
  }
}
main(process.argv.slice(2));
