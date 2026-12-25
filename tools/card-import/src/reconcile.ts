import type { TrainerSubtype } from "@open-poke-dojo/engine";

import type {
  CatalogSummary,
  NormalizedPrintArchive,
  ParsedDamage,
  RawSlotKind,
  RuleSignalId,
} from "./types.js";

const ALL_SLOT_KINDS: readonly RawSlotKind[] = ["E", "D", "F", "T", "N", "B", "V"];
const ALL_RULE_SIGNALS: readonly RuleSignalId[] = [
  "R01",
  "R02",
  "R03",
  "R04",
  "R05",
  "R06",
  "R07",
  "R08",
  "R09",
  "R10",
  "R11",
  "R12",
  "R13",
  "R14",
  "R15",
  "R16",
  "R17",
];

function summarizeBase(archives: readonly NormalizedPrintArchive[]) {
  const allRawNames = new Set<string>();
  const allLooseNames = new Set<string>();

  const partialWeaknessPrints: number[] = [];
  const missingRetreatPrints: number[] = [];
  const emptyResistanceFormulaPrints: number[] = [];

  for (const arch of archives) {
    allRawNames.add(arch.rawName);
    allLooseNames.add(arch.looseName);

    if (arch.baseFacts.weaknessPairStatus === "partial_anomaly") {
      partialWeaknessPrints.push(arch.printId);
    }
    if (
      arch.baseFacts.printedCategory === "pokemon" &&
      arch.baseFacts.retreatMissingness !== "present" &&
      arch.baseFacts.retreatMissingness !== "explicit_zero"
    ) {
      missingRetreatPrints.push(arch.printId);
    }
    if (arch.baseFacts.resistancePairStatus === "empty_string_formula") {
      emptyResistanceFormulaPrints.push(arch.printId);
    }
  }
  return {
    totalRawNames: allRawNames.size,
    totalLooseNames: allLooseNames.size,
    baseFieldAnomalies: {
      partialWeaknessPrints,
      missingRetreatPrints,
      emptyResistanceFormulaPrints,
    },
  };
}

function summarizeTrainers(archives: readonly NormalizedPrintArchive[]) {
  const trainerSubtypeCounts: Record<TrainerSubtype, number> = {
    supporter: 0,
    item: 0,
    pokemon_tool: 0,
    stadium: 0,
    unclassified: 0,
  };
  const trainerReclassifiedPrints: number[] = [];
  const trainerGluedPrefixPrints: number[] = [];
  const trainerLegacyBodyPairs = new Set<string>();
  const trainerCleanBodyPairs = new Set<string>();

  for (const arch of archives) {
    if (arch.trainer) {
      trainerSubtypeCounts[arch.trainer.adoptedSubtype] += 1;
      if (arch.trainer.reclassifiedFromRaw) trainerReclassifiedPrints.push(arch.printId);
      if (arch.trainer.hasGluedLegacyToolPrefix) trainerGluedPrefixPrints.push(arch.printId);
      trainerLegacyBodyPairs.add(`${arch.rawName}\0${arch.trainer.legacyBodyKey}`);
      trainerCleanBodyPairs.add(`${arch.rawName}\0${arch.trainer.cleanBodyKey}`);
    }
  }
  return {
    trainerSubtypeCounts,
    trainerReclassifiedPrints,
    trainerGluedPrefixPrints,
    trainerLegacyBodyPairs: trainerLegacyBodyPairs.size,
    trainerCleanBodyPairs: trainerCleanBodyPairs.size,
  };
}

function summarizeSignals(archives: readonly NormalizedPrintArchive[]) {
  const signalPrints: Record<RuleSignalId, Set<number>> = Object.fromEntries(
    ALL_RULE_SIGNALS.map((id) => [id, new Set<number>()]),
  ) as Record<RuleSignalId, Set<number>>;
  const signalNames: Record<RuleSignalId, Set<string>> = Object.fromEntries(
    ALL_RULE_SIGNALS.map((id) => [id, new Set<string>()]),
  ) as Record<RuleSignalId, Set<string>>;
  const unionSignalPrints = new Set<number>();
  const unionSignalNames = new Set<string>();
  const multiSignalPrints = new Set<number>();
  const multiSignalNames = new Set<string>();

  for (const arch of archives) {
    if (arch.ruleSignals.length > 0) {
      unionSignalPrints.add(arch.printId);
      unionSignalNames.add(arch.rawName);
      if (arch.ruleSignals.length > 1) {
        multiSignalPrints.add(arch.printId);
        multiSignalNames.add(arch.rawName);
      }
      for (const sig of arch.ruleSignals) {
        signalPrints[sig.id].add(arch.printId);
        signalNames[sig.id].add(arch.rawName);
      }
    }
  }
  const ruleSignalCounts = Object.fromEntries(
    ALL_RULE_SIGNALS.map((id) => [
      id,
      { prints: signalPrints[id].size, names: signalNames[id].size },
    ]),
  ) as CatalogSummary["ruleSignalCounts"];

  return {
    ruleSignalCounts,
    ruleSignalUnion: {
      prints: unionSignalPrints.size,
      names: unionSignalNames.size,
      multiSignalPrints: multiSignalPrints.size,
      multiSignalNames: multiSignalNames.size,
    },
  };
}

function summarizeSlots(archives: readonly NormalizedPrintArchive[]) {
  const slotRefs: Record<RawSlotKind, number> = { E: 0, D: 0, F: 0, T: 0, N: 0, B: 0, V: 0 };
  const catalogSets: Record<RawSlotKind, Set<string>> = {
    E: new Set(),
    D: new Set(),
    F: new Set(),
    T: new Set(),
    N: new Set(),
    B: new Set(),
    V: new Set(),
  };
  const printSets: Record<RawSlotKind, Set<number>> = {
    E: new Set(),
    D: new Set(),
    F: new Set(),
    T: new Set(),
    N: new Set(),
    B: new Set(),
    V: new Set(),
  };
  const nameSets: Record<RawSlotKind, Set<string>> = {
    E: new Set(),
    D: new Set(),
    F: new Set(),
    T: new Set(),
    N: new Set(),
    B: new Set(),
    V: new Set(),
  };

  const basicEnergyCounts = { total: 0, rawAttribute: 0, derivedByName: 0, conflict: 0 };
  const attackTextlessBreakdown = {
    numericWithCost: 0,
    numericMissingCost: 0,
    placeholder: 0,
    namedNoDamage: 0,
  };
  const attackDamageBreakdown: Record<ParsedDamage["kind"], number> = {
    number: 0,
    plus: 0,
    times: 0,
    minus: 0,
    sentinel: 0,
    invalid: 0,
  };
  let attackMissingCostTotal = 0;

  for (const arch of archives) {
    for (const slot of arch.rawSlots) {
      slotRefs[slot.kind] += 1;
      catalogSets[slot.kind].add(slot.catalogSignature);
      printSets[slot.kind].add(arch.printId);
      nameSets[slot.kind].add(arch.rawName);

      if (slot.kind === "B") {
        basicEnergyCounts.total += 1;
        if (arch.baseFacts.attributeSource === "raw") basicEnergyCounts.rawAttribute += 1;
        else if (arch.baseFacts.attributeSource === "basic_energy_name_map") {
          basicEnergyCounts.derivedByName += 1;
        } else if (arch.baseFacts.attributeSource === "conflict") {
          basicEnergyCounts.conflict += 1;
        }
      }

      if (slot.kind === "E" || slot.kind === "D") {
        if (slot.damage) {
          attackDamageBreakdown[slot.damage.kind] += 1;
        }
        if (
          slot.cost &&
          (slot.cost.missingness === "missing_key" || slot.cost.missingness === "explicit_null")
        ) {
          attackMissingCostTotal += 1;
        }
        if (slot.kind === "D") {
          if (slot.textlessSubtype === "numeric_with_cost")
            attackTextlessBreakdown.numericWithCost += 1;
          else if (slot.textlessSubtype === "numeric_missing_cost")
            attackTextlessBreakdown.numericMissingCost += 1;
          else if (slot.textlessSubtype === "placeholder") attackTextlessBreakdown.placeholder += 1;
          else if (slot.textlessSubtype === "named_no_damage")
            attackTextlessBreakdown.namedNoDamage += 1;
        }
      }
    }
  }
  const byKind = Object.fromEntries(
    ALL_SLOT_KINDS.map((k) => [
      k,
      {
        slotRefs: slotRefs[k],
        distinctCatalogKeys: catalogSets[k].size,
        printCount: printSets[k].size,
        rawNameCount: nameSets[k].size,
      },
    ]),
  ) as CatalogSummary["byKind"];

  const totalSlotRefs = ALL_SLOT_KINDS.reduce((acc, k) => acc + slotRefs[k], 0);
  const totalExactCatalogPositions = ALL_SLOT_KINDS.reduce(
    (acc, k) => acc + catalogSets[k].size,
    0,
  );

  return {
    byKind,
    totalSlotRefs,
    totalExactCatalogPositions,
    basicEnergyCounts,
    attackTextlessBreakdown,
    attackDamageBreakdown,
    attackMissingCostTotal,
  };
}

/**
 * Stage 6: Build exact catalog summary across all 7 slot kinds (E/D/F/T/N/B/V),
 * trainer dual comparison counts (795 legacy vs 792 clean), energy breakdown, and R01-R17 stats.
 */
export function buildCatalogSummary(archives: readonly NormalizedPrintArchive[]): CatalogSummary {
  const {
    byKind,
    totalSlotRefs,
    totalExactCatalogPositions,
    basicEnergyCounts,
    attackTextlessBreakdown,
    attackDamageBreakdown,
    attackMissingCostTotal,
  } = summarizeSlots(archives);
  const { totalRawNames, totalLooseNames, baseFieldAnomalies } = summarizeBase(archives);
  return {
    byKind,
    totalSlotRefs,
    totalExactCatalogPositions,
    totalPrints: archives.length,
    totalRawNames,
    totalLooseNames,
    ...summarizeTrainers(archives),
    basicEnergyCounts,
    attackTextlessBreakdown,
    attackDamageBreakdown,
    attackMissingCostTotal,
    ...summarizeSignals(archives),
    baseFieldAnomalies,
  };
}

export { buildReverseDependencies } from "./dependencies.js";
export { crossCheckAgainstMatrix09 } from "./matrix.js";
export { evaluateHandoffGates } from "./checks.js";
