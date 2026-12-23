import { readFileSync } from "node:fs";
import { readContentJson } from "@open-poke-dojo/cards/client";
import { evaluatePolicy } from "./evaluate.js";
try {
  const args = process.argv.slice(2);
  if (args.length !== 1) throw Error("Usage: evaluate <reviewed-request.json>");
  console.log(JSON.stringify(evaluatePolicy(readContentJson(readFileSync(args[0]!), "authoring"))));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Invalid evaluation request");
  process.exitCode = 1;
}
