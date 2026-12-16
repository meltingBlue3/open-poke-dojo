import path from "node:path";
import { runCardPipeline, writeBatchArtifacts } from "./pipeline.js";

function parseArgs(argv: readonly string[]): {
  readonly dbPath: string;
  readonly outDir: string;
  readonly matrix09Path?: string;
} {
  const baseCwd = process.env["INIT_CWD"] || process.cwd();
  let dbPath = "";
  let outDir = path.resolve(baseCwd, "artifacts", "card-batches");
  let matrix09Path: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--db" && argv[i + 1]) {
      dbPath = path.resolve(baseCwd, argv[i + 1]!);
      i += 1;
    } else if (arg === "--out" && argv[i + 1]) {
      outDir = path.resolve(baseCwd, argv[i + 1]!);
      i += 1;
    } else if (arg === "--verify-09" && argv[i + 1]) {
      matrix09Path = path.resolve(baseCwd, argv[i + 1]!);
      i += 1;
    }
  }

  if (!dbPath) {
    console.error(
      "Usage: pnpm card-import --db <path/to/cards.sqlite3> [--out <output-dir>] [--verify-09 <09-rule-coverage.json>]",
    );
    process.exit(1);
  }
  return matrix09Path ? { dbPath, outDir, matrix09Path } : { dbPath, outDir };
}

const args = parseArgs(process.argv.slice(2));
const started = performance.now();

const result = runCardPipeline({
  sqlitePath: args.dbPath,
  ...(args.matrix09Path ? { matrix09Path: args.matrix09Path } : {}),
  scope: {
    sourceSystem: "wishlab-sqlite",
    dataset: "cards",
    region: "CN",
    language: "zh-CN",
    scopeKind: "full_snapshot",
    completeCredential: true,
    effectiveAt: "2026-12-16T00:00:00Z",
  },
  purpose: "formal",
});

const batchDir = writeBatchArtifacts(result, args.outDir);
const elapsedMs = Math.round(performance.now() - started);

console.log(`Batch ID: ${result.manifest.batchId}`);
console.log(`Elapsed:  ${elapsedMs} ms`);
console.log(`Output:   ${batchDir}`);
console.log(`Digests:`);
console.log(`  printIds:     ${result.snapshot.digests.printIdsSha256}`);
console.log(`  projection09: ${result.snapshot.digests.projection09Sha256}`);
console.log(`  sevenColumn:  ${result.snapshot.digests.sevenColumnSha256}`);
console.log(
  `Totals:   ${result.catalog.totalPrints} prints / ${result.catalog.totalRawNames} raw names / ${result.catalog.totalSlotRefs} raw slots / ${result.catalog.totalExactCatalogPositions} exact catalog positions`,
);
console.log(
  `Verdicts: integrity=${result.batchIntegrity}, ready=${result.manifest.verdicts.readyForAuthoringPrints}, review_or_reject=${result.manifest.verdicts.reviewOrRejectOnlyPrints}, ruleAdmission=${result.manifest.verdicts.ruleAdmission}`,
);
console.log(
  `Gates:    ${result.gates.map((g) => `${g.gate}=${g.passed ? "PASS" : "FAIL"}`).join(", ")}`,
);

if (result.matrix09Check) {
  console.log(
    `09 Check: prints=${String(result.matrix09Check.matchedPrints)}, slots=${String(result.matrix09Check.matchedTotalSlots)}, R01-R17=${String(result.matrix09Check.matchedRuleSignalSets)}, multiTextMismatches=${result.matrix09Check.multiTextRepVsDisplayMismatchGroups}/${result.matrix09Check.multiTextParentsTotal}`,
  );
}

if (!result.canHandoff) {
  process.exit(1);
}
