import { comparePrintId } from "@open-poke-dojo/cards/print-id";
// Reconstruct each historical review, including superseded Step 1 registry rows.
// No database is needed for the active facts/registry integrity checks.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { authoringInput } from "../../card-content/dist/authoring.js";
import { fingerprint } from "../dist/product-snapshot.js";
const read = (name) => JSON.parse(readFileSync(resolve(import.meta.dirname, name), "utf8"));
const ledger = read("historical-batch.json");
const x = authoringInput(resolve(import.meta.dirname, "../../../content/source"));
function reviewed(batch, previous) {
  const r = batch.receipt;
  if (fingerprint(r) !== batch.reviewSha256) throw Error("Changed review receipt");
  const scope = r.reviewedScope;
  const rows = x.eligibility.facts
    .filter(({ facts }) =>
      facts.practiceProduct?.evidence.some(
        (e) => e.uri === scope.evidence.uri && e.revision === scope.evidence.revision,
      ),
    )
    .sort((a, b) => comparePrintId(a.printId, b.printId));
  const digest = fingerprint(rows.map((row) => [row.printId, fingerprint(row)]));
  if (digest !== (previous ? batch.retainedFactsSha256 : r.factsSha256))
    throw Error("Changed reviewed facts");
  const ids = new Set([
    ...rows.map((row) => row.printId),
    ...(previous ? batch.supersededPrintIds : []),
  ]);
  const prints = x.prints
    .filter((p) => ids.has(p.printId))
    .sort((a, b) => comparePrintId(a.printId, b.printId));
  if (
    prints.length !== r.registered ||
    fingerprint(
      prints.map(({ printId, gameplayId, setCode, collectorNumber }) => ({
        printId,
        gameplayId,
        setCode,
        collectorNumber,
      })),
    ) !== r.registrySha256
  )
    throw Error("Changed reviewed registry");
  return {
    scope,
    registry: { prints },
    verify: {
      registered: prints.length,
      active: rows.length,
      activeFactsSha256: digest,
      reviewSha256: batch.reviewSha256,
    },
  };
}
const [mode, vintage = "step2", ...extra] = process.argv.slice(2);
if (
  !["scope", "registry", "verify"].includes(mode) ||
  !["step1", "step2", "step3"].includes(vintage) ||
  extra.length
)
  throw Error("usage: historical-batch-input.mjs scope|registry|verify [step1|step2|step3]");
const batches = {
  step1: reviewed(ledger.previous, true),
  step2: reviewed(ledger, false),
  step3: reviewed(read("historical-retention.json"), false),
};
process.stdout.write(JSON.stringify(batches[vintage][mode]) + "\n");
