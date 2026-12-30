import { isCardPrintId } from "@open-poke-dojo/cards/print-id";
import { readFileSync } from "node:fs";
import { planDrafts, writeDrafts } from "./recipe-drafts.js";
import { parseArgs } from "node:util";
import { readConfirmedSource } from "@open-poke-dojo/card-import";
import { maxRecipePrints, recipeReport } from "./recipes.js";

const usage =
  "card-recipes --store STORE --confirmed-batch ID --manifest-sha256 DIGEST --ids cn:1,cn:209 [--map FILE --draft-dir NEW_EXTERNAL_DIRECTORY]";
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") console.log(usage);
  else {
    const string = { type: "string" } as const;
    const { values, tokens } = parseArgs({
      args,
      tokens: true,
      options: {
        store: string,
        "confirmed-batch": string,
        "manifest-sha256": string,
        ids: string,
        map: string,
        "draft-dir": string,
      },
    });
    const { store, "confirmed-batch": batch, "manifest-sha256": digest, ids } = values;
    const writing = values.map !== undefined || values["draft-dir"] !== undefined;
    if (
      tokens.length !== (writing ? 6 : 4) ||
      tokens.length !== Object.keys(values).length ||
      (writing && (!values.map?.trim() || !values["draft-dir"]?.trim())) ||
      !store?.trim() ||
      !batch ||
      !digest ||
      !ids
    )
      throw Error(usage);
    const inputs = ids.split(",");
    if (inputs.length > maxRecipePrints || !inputs.every(isCardPrintId))
      throw Error("Expected 1–128 canonical print IDs");
    const source = readConfirmedSource(store, batch, digest);
    const selected = inputs;
    console.log(
      JSON.stringify(
        writing
          ? writeDrafts(
              values["draft-dir"]!,
              store,
              planDrafts(source, selected, readFileSync(values.map!)),
            )
          : recipeReport(source, selected),
      ),
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not generate candidate recipes");
  process.exitCode = 1;
}
