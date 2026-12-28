// Reconstruct the current emission or the exact preceding Step 1 registry.
// No database is needed for the active facts/registry integrity checks.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { authoringInput } from "../../card-content/dist/authoring.js";
import { fingerprint } from "../dist/product-snapshot.js";
const ledger = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "historical-batch.json"), "utf8"),
);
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
    .sort((a, b) => a.printId - b.printId);
  const digest = fingerprint(rows.map((row) => [row.printId, fingerprint(row)]));
  if (digest !== (previous ? batch.retainedFactsSha256 : r.factsSha256))
    throw Error("Changed reviewed facts");
  const ids = new Set([
    ...rows.map((row) => row.printId),
    ...(previous ? batch.supersededPrintIds : []),
  ]);
  const prints = x.prints.filter((p) => ids.has(p.printId)).sort((a, b) => a.printId - b.printId);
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
  !["step1", "step2"].includes(vintage) ||
  extra.length
)
  throw Error("usage: historical-batch-input.mjs scope|registry|verify [step1|step2]");
const current = reviewed(ledger, false),
  prior = reviewed(ledger.previous, true);
process.stdout.write(JSON.stringify((vintage === "step1" ? prior : current)[mode]) + "\n");
