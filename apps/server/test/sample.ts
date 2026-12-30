import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { normalizeHistoricalPackage, buildPackage } from "@open-poke-dojo/cards";
import { packageProvider } from "../src/content.js";
export function sample(version = "sample-1", replace = false, block = false) {
  const data = JSON.parse(
    readFileSync(new URL("../../../content/packages/sample-1.json", import.meta.url), "utf8"),
  );
  Object.assign(data, normalizeHistoricalPackage(data));
  delete data.schemaVersion;
  delete data.sha256;
  data.version = version;
  const eevee = data.revisions.find(
    (r: { definition: { gameplayId: string } }) => r.definition.gameplayId === "eevee",
  );
  eevee.face = { slotText: { "slot.bite": replace ? "新版本招式" : "冻结的招式说明" } };
  if (replace) {
    eevee.definition.name = "新版本";
    eevee.definition.hp = 100;
  }
  if (block) data.formats[0].unresolvedCombinations = [["D0033", "T0297.2"]];
  return packageProvider(
    buildPackage(data, (bytes) => createHash("sha256").update(bytes).digest("hex")),
  );
}
