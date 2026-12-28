// Reconstruct the actual registry supplied to batch-cli, not every print sharing a product.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { authoringInput } from "../../card-content/dist/authoring.js";
import { fingerprint } from "../dist/product-snapshot.js";

const { receipt } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "historical-batch.json"), "utf8"),
);
const x = authoringInput(resolve(import.meta.dirname, "../../../content/source"));
const scope = receipt.reviewedScope;
const rows = x.eligibility.facts
  .filter(({ facts }) =>
    facts.practiceProduct?.evidence.some(
      (e) => e.uri === scope.evidence.uri && e.revision === scope.evidence.revision,
    ),
  )
  .sort((a, b) => a.printId - b.printId);
if (
  rows.length !== receipt.generated ||
  fingerprint(rows.map((r) => [r.printId, fingerprint(r)])) !== receipt.factsSha256
)
  throw Error("Stored facts differ from the reviewed emission");
const ids = new Set(rows.map((r) => r.printId));
const prints = x.prints.filter((p) => ids.has(p.printId)).sort((a, b) => a.printId - b.printId);
const crosswalk = prints.map(({ printId, gameplayId, setCode, collectorNumber }) => ({
  printId,
  gameplayId,
  setCode,
  collectorNumber,
}));
if (fingerprint(crosswalk) !== receipt.registrySha256) throw Error("Changed reviewed registry");
const mode = process.argv[2];
if (process.argv.length !== 3 || !["scope", "registry", "verify"].includes(mode))
  throw Error("usage: historical-batch-input.mjs scope|registry|verify");
const output =
  mode === "scope"
    ? scope
    : mode === "registry"
      ? { prints }
      : { registered: prints.length, factsSha256: receipt.factsSha256 };
process.stdout.write(JSON.stringify(output) + "\n");
