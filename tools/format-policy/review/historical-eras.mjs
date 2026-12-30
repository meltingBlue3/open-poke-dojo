// Maintainer tool (not a runtime dependency). Keep every registered print in
// the compiler: filtering the registry to the decks hides colliding numbers.
import { resolve } from "node:path";
import { authoringInput } from "../../card-content/dist/authoring.js";
import { deriveMembership } from "../../card-content/dist/membership.js";

const keys = ["era-cs1.5c", "era-cs6ac-cs6bc", "era-csve1c2", "era-csv3c"];
function counts(cards, decisions) {
  const result = {
    total: 0,
    physicalLegal: 0,
    physicalUnknown: 0,
    direct: 0,
    witness: 0,
    blocked: 0,
    blockers: [],
  };
  for (const { printId, count } of cards) {
    const decision = decisions.get(printId);
    if (!decision) throw Error("Missing membership decision for " + printId);
    result.total += count;
    if (decision.physicalEligibility.verdict === "legal") result.physicalLegal += count;
    if (decision.physicalEligibility.verdict === "unknown") result.physicalUnknown += count;
    if (!decision.selectedForBuild) {
      result.blocked += count;
      result.blockers.push({ printId, count, reason: decision.admission.reason });
    } else if (decision.practiceWitness) result.witness += count;
    else result.direct += count;
  }
  return result;
}

function simulate(input, formatId, oldIds) {
  const format = input.formats.find((f) => f.id === formatId);
  const revision = "cn-" + format.startsOn.replaceAll("-", "") + "-practice-r1";
  const membership = {
    kind: "source-policy",
    policyId: "dojo-source-" + formatId,
    revision,
    mode: "practice",
    asOf: format.startsOn,
  };
  const decks = input.presets.filter((d) => d.format === formatId);
  const ids = new Set(decks.flatMap((d) => d.cards.map((c) => c.printId)));
  if (formatId === "era-csv3c") ids.add("cn:16129");
  const compiled = deriveMembership(
    { ...input, formats: [{ ...format, membership }] },
    { format: formatId, printIds: ids },
  );
  const report = compiled.report.formats[0];
  const nextIds = compiled.body.formats[0].playablePrintIds;
  const before = new Set(oldIds),
    after = new Set(nextIds);
  const decisions = new Map(report.decisions.map((d) => [d.printId, d]));
  return {
    formatId,
    membership,
    selectedPool: report.counts.selected,
    poolDiff: {
      before: oldIds.length,
      after: nextIds.length,
      added: nextIds.filter((id) => !before.has(id)),
      removed: oldIds.filter((id) => !after.has(id)),
    },
    decks: decks.map((d) => ({ id: d.id, ...counts(d.cards, decisions) })),
    unique: counts(
      [...ids].map((printId) => ({ printId, count: 1 })),
      decisions,
    ),
    ...(formatId === "era-csv3c" ? { retained: decisions.get("cn:16129") } : {}),
  };
}

const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== "--require-ready"))
  throw Error("usage: node historical-eras.mjs [--require-ready]");
const input = authoringInput(resolve(import.meta.dirname, "../../../content/source"));
const baseline = deriveMembership(input, false).body.formats;
const results = keys.map((id) =>
  simulate(input, id, baseline.find((f) => f.id === id).playablePrintIds),
);
const decks = results.flatMap((r) => r.decks);
const ready =
  decks.length === 10 &&
  decks.every((d) => d.total === 60 && d.direct + d.witness === 60 && d.blocked === 0) &&
  results.every((r) => r.unique.blocked === 0) &&
  results.find((r) => r.formatId === "era-csv3c").retained?.selectedForBuild === true;
process.stdout.write(JSON.stringify({ ready, results }, null, 2) + "\n");
if (!ready && args.includes("--require-ready")) process.exitCode = 1;
