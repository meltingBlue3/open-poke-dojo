import { parseArgs } from "node:util";
import { readConfirmedSource } from "@open-poke-dojo/card-import";
import { maxRecipePrints, recipeReport } from "./recipes.js";

const usage =
  "card-recipes --store STORE --confirmed-batch ID --manifest-sha256 DIGEST --ids 1,209";
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") console.log(usage);
  else {
    const string = { type: "string" } as const;
    const { values, tokens } = parseArgs({
      args,
      tokens: true,
      options: { store: string, "confirmed-batch": string, "manifest-sha256": string, ids: string },
    });
    const { store, "confirmed-batch": batch, "manifest-sha256": digest, ids } = values;
    if (tokens.length !== 4 || !store?.trim() || !batch || !digest || !ids) throw Error(usage);
    const inputs = ids.split(",");
    if (inputs.length > maxRecipePrints || !inputs.every((s) => /^[1-9]\d*$/u.test(s)))
      throw Error("Expected 1–128 positive decimal print IDs");
    const report = recipeReport(readConfirmedSource(store, batch, digest), inputs.map(Number));
    console.log(JSON.stringify(report));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not generate candidate recipes");
  process.exitCode = 1;
}
