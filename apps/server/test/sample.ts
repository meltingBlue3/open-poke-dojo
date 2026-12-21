import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { buildPackage } from "@open-poke-dojo/cards";
import { packageProvider } from "../src/content.js";
export function sample(version = "sample-1", replace = false, block = false) {
  const data = JSON.parse(
    readFileSync(
      new URL("../../../tools/card-content/examples/starter.json", import.meta.url),
      "utf8",
    ),
  );
  data.version = version;
  if (replace) {
    data.cards[1].definition.name = "新版本";
    data.cards[1].definition.hp = 100;
  }
  if (block) data.unresolvedCombinations = [["D0033", "T0297.2"]];
  return packageProvider(
    buildPackage(data, (bytes) => createHash("sha256").update(bytes).digest("hex")),
  );
}
