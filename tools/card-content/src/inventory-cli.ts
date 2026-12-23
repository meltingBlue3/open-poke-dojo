import { once } from "node:events";
import { parseArgs } from "node:util";
import { readConfirmedSource } from "@open-poke-dojo/card-import";
import { inventoryPrint, selectPrintIds, summarizeSource } from "./inventory.js";

const usage =
  "card-inventory summary|prints --store STORE --confirmed-batch ID --manifest-sha256 DIGEST (prints requires --ids 1,2 or --all)";
async function emit(row: unknown) {
  if (!process.stdout.write(JSON.stringify(row) + "\n")) await once(process.stdout, "drain");
}
async function main([command, ...args]: string[]) {
  if (command === "--help" && !args.length) return console.log(usage);
  if (command !== "summary" && command !== "prints") throw Error(usage);
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      store: { type: "string" },
      "confirmed-batch": { type: "string" },
      "manifest-sha256": { type: "string" },
      ids: { type: "string" },
      all: { type: "boolean" },
    },
  });
  if (tokens.length !== Object.keys(values).length) throw Error("Duplicate or unexpected argument");
  const { store, "confirmed-batch": batch, "manifest-sha256": digest, ids, all } = values;
  if (!store?.trim() || !batch || !digest) throw Error(usage);
  if (command === "summary" ? ids !== undefined || all : (ids !== undefined) === Boolean(all))
    throw Error(usage);
  const requested =
    ids === undefined
      ? "all"
      : ids.split(",").map((id) => (/^[1-9]\d*$/u.test(id) ? Number(id) : NaN));
  const source = readConfirmedSource(store, batch, digest);
  const selected = command === "summary" ? [] : selectPrintIds(source, requested);
  await emit(summarizeSource(source));
  for (const id of selected) await emit(inventoryPrint(source, id));
}
main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Inventory failed");
  process.exitCode = 1;
});
