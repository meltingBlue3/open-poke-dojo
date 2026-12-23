import { parseArgs } from "node:util";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { readContentJson } from "@open-poke-dojo/cards/client";
import { readConfirmedSource } from "@open-poke-dojo/card-import";
import { z } from "zod";
import { buildBatchFacts, catalogCoverage, registryPrint } from "./batch-facts.js";

const usage =
  "batch-facts coverage|preview|emit --store DIR --confirmed-batch ID --manifest-sha256 SHA --db FROZEN.sqlite3 [preview/emit: --registry cards/ (--scope cohort.json | --scope-json JSON)] [emit: --review-sha256 SHA]";
const read = (path: string) => readContentJson(readFileSync(path), "authoring");
function registry(path: string) {
  const shard = z.object({ prints: registryPrint.array() });
  if (!statSync(path).isDirectory()) return shard.parse(read(path)).prints;
  return readdirSync(path, { withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith(".json"))
    .map((f) => f.name)
    .sort()
    .flatMap((f) => shard.parse(read(join(path, f))).prints);
}
function main([command, ...args]: string[]) {
  if (command === "--help") return console.log(usage);
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      store: { type: "string" },
      "confirmed-batch": { type: "string" },
      "manifest-sha256": { type: "string" },
      db: { type: "string" },
      registry: { type: "string" },
      scope: { type: "string" },
      "scope-json": { type: "string" },
      "review-sha256": { type: "string" },
    },
  });
  const {
    store,
    db,
    registry: path,
    scope,
    "confirmed-batch": batch,
    "manifest-sha256": manifest,
    "review-sha256": pin,
  } = values;
  if (!store || !db || !batch || !manifest || tokens.length !== Object.keys(values).length)
    throw Error(usage);
  if (command === "coverage") {
    if (
      path !== undefined ||
      scope !== undefined ||
      values["scope-json"] !== undefined ||
      pin !== undefined
    )
      throw Error(usage);
    return console.log(
      JSON.stringify(catalogCoverage(readConfirmedSource(store, batch, manifest), db)),
    );
  }
  if (
    !path ||
    (scope === undefined) === (values["scope-json"] === undefined) ||
    (command !== "preview" && command !== "emit") ||
    (command === "emit") !== !!pin
  )
    throw Error(usage);
  const source = readConfirmedSource(store, batch, manifest);
  const { facts, ...review } = buildBatchFacts(
    source,
    db,
    registry(path),
    scope !== undefined
      ? read(scope)
      : readContentJson(Buffer.from(values["scope-json"]!), "authoring"),
  );
  if (command === "emit" && pin !== review.reviewSha256) throw Error("STALE_BATCH_REVIEW");
  console.log(JSON.stringify(command === "preview" ? review : { ...review, facts }));
}
try {
  main(process.argv.slice(2));
} catch (e) {
  console.error(e instanceof Error ? e.message : "Batch facts failed");
  process.exitCode = 1;
}
