import { comparePrintId } from "@open-poke-dojo/cards/print-id";
import { hash, prepareMembership, type Trace } from "./membership-input.js";
import { deriveFormat } from "./membership-format.js";
import type { Evaluators } from "./membership-format-input.js";

export function deriveMembership(input: unknown, trace: Trace = {}) {
  const prepared = prepareMembership(input, trace);
  const { rest, reviewedFormats } = prepared;
  const evaluators: Evaluators = new Map();
  const reports = [];
  const result = [];
  const lockedFormats = [];
  const lockedPrints = new Map<string, string>();
  const lockedRevisions = new Map<string, string>();
  for (const profile of reviewedFormats.values()) {
    const derived = deriveFormat(
      profile,
      prepared,
      evaluators,
      { lockedPrints, lockedRevisions },
      trace,
    );
    if (derived.report) reports.push(derived.report);
    lockedFormats.push(derived.locked);
    result.push(derived.body);
  }
  const sortedPrints = Object.fromEntries(
    [...lockedPrints].sort((a, b) => comparePrintId(a[0], b[0])),
  );
  const sortedRevisions = Object.fromEntries([...lockedRevisions].sort());
  // Never relax unresolved pair isolation. The v3 writer also validates every
  // published preset against exactly the derived profile and validates the DSL.
  return {
    lock: {
      schemaVersion: 3,
      formats: lockedFormats,
      rosters: rest.presets.map((p) => ({
        id: p.id,
        format: p.format,
        cards: p.cards.map((c) => c.printId + "x" + c.count).join(" "),
      })),
      lockedPrintsCount: lockedPrints.size,
      printSha256: hash(sortedPrints),
      lockedRevisionsCount: lockedRevisions.size,
      revisionSha256: hash(sortedRevisions),
    },
    body: { ...rest, formats: result },
    report: { version: rest.version, formats: reports },
  };
}
