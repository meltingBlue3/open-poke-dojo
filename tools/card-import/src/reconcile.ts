import fs from "node:fs";
import type { TrainerSubtype } from "@open-poke-dojo/engine";
import type { BatchIntegrityVerdict, HandoffGateResult } from "@open-poke-dojo/cards";
import type {
  CatalogSummary,
  FrozenSourceSnapshot,
  Matrix09CrossCheck,
  NormalizedPrintArchive,
  ParsedDamage,
  RawSlotKind,
  ReverseDependencyEdge,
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

/**
 * Stage 6: Build exact catalog summary across all 7 slot kinds (E/D/F/T/N/B/V),
 * trainer dual comparison counts (795 legacy vs 792 clean), energy breakdown, and R01-R17 stats.
 */
export function buildCatalogSummary(archives: readonly NormalizedPrintArchive[]): CatalogSummary {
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

  const allRawNames = new Set<string>();
  const allLooseNames = new Set<string>();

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

    if (arch.trainer) {
      trainerSubtypeCounts[arch.trainer.adoptedSubtype] += 1;
      if (arch.trainer.reclassifiedFromRaw) trainerReclassifiedPrints.push(arch.printId);
      if (arch.trainer.hasGluedLegacyToolPrefix) trainerGluedPrefixPrints.push(arch.printId);
      trainerLegacyBodyPairs.add(`${arch.rawName}\0${arch.trainer.legacyBodyKey}`);
      trainerCleanBodyPairs.add(`${arch.rawName}\0${arch.trainer.cleanBodyKey}`);
    }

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

  const ruleSignalCounts = Object.fromEntries(
    ALL_RULE_SIGNALS.map((id) => [
      id,
      { prints: signalPrints[id].size, names: signalNames[id].size },
    ]),
  ) as CatalogSummary["ruleSignalCounts"];

  return {
    byKind,
    totalSlotRefs,
    totalExactCatalogPositions,
    totalPrints: archives.length,
    totalRawNames: allRawNames.size,
    totalLooseNames: allLooseNames.size,
    trainerSubtypeCounts,
    trainerReclassifiedPrints,
    trainerGluedPrefixPrints,
    trainerLegacyBodyPairs: trainerLegacyBodyPairs.size,
    trainerCleanBodyPairs: trainerCleanBodyPairs.size,
    basicEnergyCounts,
    attackTextlessBreakdown,
    attackDamageBreakdown,
    attackMissingCostTotal,
    ruleSignalCounts,
    ruleSignalUnion: {
      prints: unionSignalPrints.size,
      names: unionSignalNames.size,
      multiSignalPrints: multiSignalPrints.size,
      multiSignalNames: multiSignalNames.size,
    },
    baseFieldAnomalies: {
      partialWeaknessPrints,
      missingRetreatPrints,
      emptyResistanceFormulaPrints,
    },
  };
}

/**
 * Stage 6: Build reverse dependency graph (Spec 13 App 5 §3.1) so incremental updates
 * never miss indirect readers (name queries, trainer subtype queries, retreat cost / HP queries,
 * rule signals, and embedded granted VSTAR powers).
 */
export function buildReverseDependencies(
  archives: readonly NormalizedPrintArchive[],
): ReverseDependencyEdge[] {
  const edges: ReverseDependencyEdge[] = [];
  const printsByName = new Map<string, number[]>();

  for (const arch of archives) {
    const list = printsByName.get(arch.rawName) ?? [];
    list.push(arch.printId);
    printsByName.set(arch.rawName, list);

    if (arch.trainer) {
      edges.push({
        factKind: "trainer_subtype",
        factKey: arch.trainer.adoptedSubtype,
        sourcePrintId: arch.printId,
        readerKind: "category_search_and_item_lock",
        readerRef: `subtype:${arch.trainer.adoptedSubtype}`,
      });
    }
    if (arch.baseFacts.printedCategory === "pokemon") {
      edges.push({
        factKind: "retreat_cost",
        factKey: String(arch.baseFacts.retreatCost ?? "missing"),
        sourcePrintId: arch.printId,
        readerKind: "retreat_filter_readers",
        readerRef: "query:retreatCost",
      });
      edges.push({
        factKind: "hp",
        factKey: String(arch.baseFacts.hp ?? "missing"),
        sourcePrintId: arch.printId,
        readerKind: "hp_filter_readers",
        readerRef: "query:hp",
      });
    }
    for (const sig of arch.ruleSignals) {
      edges.push({
        factKind: "rule_signal",
        factKey: sig.id,
        sourcePrintId: arch.printId,
        readerKind: "rule_box_and_restriction_readers",
        readerRef: `signal:${sig.id}`,
      });
    }
    for (const gp of arch.grantedPowers) {
      edges.push({
        factKind: "granted_power",
        factKey: gp.powerKind,
        sourcePrintId: arch.printId,
        readerKind: "vstar_shared_quota_and_deck_reachability",
        readerRef: `grant:${gp.powerKind}`,
      });
    }
  }

  for (const [name, ids] of printsByName) {
    if (ids.length > 1) {
      for (const pid of ids) {
        edges.push({
          factKind: "card_name",
          factKey: name,
          sourcePrintId: pid,
          readerKind: "same_name_group",
          readerRef: `name:${name}`,
        });
      }
    }
  }

  return edges.sort((a, b) =>
    `${a.factKind}:${a.factKey}:${a.sourcePrintId}:${a.readerRef}`.localeCompare(
      `${b.factKind}:${b.factKey}:${b.sourcePrintId}:${b.readerRef}`,
    ),
  );
}

interface Matrix09Json {
  readonly rows: readonly {
    readonly id: string;
    readonly k: string;
    readonly n: string;
    readonly p: number;
    readonly t: string;
  }[];
  readonly variants: readonly {
    readonly id: string;
    readonly k: string;
    readonly n: string;
    readonly p: number;
    readonly t: string;
    readonly f: number;
  }[];
  readonly printIndex: readonly [
    number,
    string,
    string,
    readonly string[],
    readonly string[],
    readonly string[],
    string | null,
  ][];
}

/**
 * Stage 7: Member-level cross-check against historical `09-rule-coverage.json`
 * (including auditing the 45 multi-text parent groups & 22 representative-vs-display mismatches, P21).
 */
export function crossCheckAgainstMatrix09(
  archives: readonly NormalizedPrintArchive[],
  matrix09Path: string,
): Matrix09CrossCheck {
  const cov = JSON.parse(fs.readFileSync(matrix09Path, "utf8")) as Matrix09Json;
  const archiveById = new Map(archives.map((a) => [a.printId, a]));

  const slotCountMismatches: string[] = [];
  const ruleSignalMismatches: string[] = [];

  const matchedPrints = cov.printIndex.length === archives.length;
  let matrixTotalSlots = 0;
  let pipelineTotalSlots = 0;

  const matrixSignalMembers = new Map<string, Set<number>>();
  const pipelineSignalMembers = new Map<string, Set<number>>();
  for (const s of ALL_RULE_SIGNALS) {
    matrixSignalMembers.set(s, new Set());
    pipelineSignalMembers.set(s, new Set());
  }

  for (const entry of cov.printIndex) {
    const [printId, , , slotIds, sigIds] = entry;
    matrixTotalSlots += slotIds.length;
    for (const s of sigIds) {
      matrixSignalMembers.get(s)?.add(printId);
    }

    const arch = archiveById.get(printId);
    if (!arch) {
      slotCountMismatches.push(`print ${printId} missing in pipeline archives`);
      continue;
    }
    pipelineTotalSlots += arch.rawSlots.length;
    for (const s of arch.ruleSignals) {
      pipelineSignalMembers.get(s.id)?.add(printId);
    }
    if (arch.rawSlots.length !== slotIds.length) {
      slotCountMismatches.push(
        `print ${printId} (${arch.rawName}): pipeline slots=${arch.rawSlots.length} vs 09 slots=${slotIds.length}`,
      );
    }
  }

  for (const sig of ALL_RULE_SIGNALS) {
    const expected = matrixSignalMembers.get(sig)!;
    const actual = pipelineSignalMembers.get(sig)!;
    for (const id of expected) {
      if (!actual.has(id)) ruleSignalMismatches.push(`${sig}: missing print ${id}`);
    }
    for (const id of actual) {
      if (!expected.has(id)) ruleSignalMismatches.push(`${sig}: extra print ${id}`);
    }
  }

  // Audit the 45 multi-text parent groups (Spec 13 App 6 §2.1 & P21)
  const variantsByParent = new Map<string, Matrix09Json["variants"][number][]>();
  for (const v of cov.variants) {
    const parentId = v.id.split(".")[0]!;
    const list = variantsByParent.get(parentId) ?? [];
    list.push(v);
    variantsByParent.set(parentId, list);
  }
  const parentRowById = new Map(cov.rows.map((r) => [r.id, r]));
  const printToSlots09 = new Map(cov.printIndex.map((e) => [e[0], e[3]]));

  let mismatchGroups = 0;
  let affectedPrints = 0;
  for (const [parentId, vars] of variantsByParent) {
    const parent = parentRowById.get(parentId);
    if (!parent) continue;
    const repSlots = printToSlots09.get(parent.p) ?? [];
    const repVariantId = repSlots.find((s) => s.startsWith(`${parentId}.`));
    const repVariant = vars.find((v) => v.id === repVariantId);
    if (repVariant && repVariant.t !== parent.t) {
      mismatchGroups += 1;
    }
    for (const v of vars) {
      if (v.t !== parent.t) {
        affectedPrints += v.f;
      }
    }
  }

  return {
    matchedPrints,
    matchedTotalSlots: matrixTotalSlots === pipelineTotalSlots && slotCountMismatches.length === 0,
    matchedRuleSignalSets: ruleSignalMismatches.length === 0,
    ruleSignalMismatches,
    slotCountMismatches,
    multiTextParentsTotal: variantsByParent.size,
    multiTextRepVsDisplayMismatchGroups: mismatchGroups,
    multiTextAffectedPrintsIfParentApplied: affectedPrints,
  };
}

/**
 * Stage 7: Evaluate all 7 Handoff Gates before handing off to Spec 12 (Spec 13 App 6 §6.1).
 */
export function evaluateHandoffGates(params: {
  readonly snapshot: FrozenSourceSnapshot;
  readonly archives: readonly NormalizedPrintArchive[];
  readonly catalog: CatalogSummary;
  readonly reverseDependencies: readonly ReverseDependencyEdge[];
  readonly matrix09Check: Matrix09CrossCheck | null;
  readonly incrementalEquivalenceVerified: boolean;
  readonly purpose: "formal" | "validation_only";
}): { readonly batchIntegrity: BatchIntegrityVerdict; readonly gates: HandoffGateResult[] } {
  const {
    snapshot,
    archives,
    catalog,
    reverseDependencies,
    matrix09Check,
    incrementalEquivalenceVerified,
  } = params;

  const sourceBlockers = [...snapshot.batchBlockingErrors];
  if (snapshot.scope.scopeKind === "subset_draft" && params.purpose === "formal") {
    sourceBlockers.push("subset_draft_cannot_pass_formal_source_gate");
  }

  const archiveBlockers: string[] = [];
  if (archives.length !== snapshot.records.length) {
    archiveBlockers.push(
      `archive_count_mismatch: archives=${archives.length} vs snapshot=${snapshot.records.length}`,
    );
  }
  if (matrix09Check && !matrix09Check.matchedTotalSlots) {
    archiveBlockers.push(
      `matrix09_slot_mismatch: ${matrix09Check.slotCountMismatches.slice(0, 5).join("; ")}`,
    );
  }

  const correctionBlockers: string[] = [];
  for (const arch of archives) {
    for (const app of arch.decisionApplications) {
      if (app.outcome === "conflict_unresolved") {
        correctionBlockers.push(`decision_conflict_on_print_${arch.printId}:${app.decisionId}`);
      }
    }
  }

  const relationBlockers: string[] = [];
  if (matrix09Check && !matrix09Check.matchedRuleSignalSets) {
    relationBlockers.push(
      `matrix09_signal_mismatch: ${matrix09Check.ruleSignalMismatches.slice(0, 5).join("; ")}`,
    );
  }

  const correctnessBlockers: string[] = [];
  if (!incrementalEquivalenceVerified) {
    correctnessBlockers.push("incremental_full_equivalence_not_verified");
  }

  const isolationBlockers: string[] = [];
  // Ensure no print with blocking findings leaked into ready_for_authoring
  for (const arch of archives) {
    if (arch.dataAvailability === "ready_for_authoring" && arch.availabilityBlockers.length > 0) {
      isolationBlockers.push(`print_${arch.printId}_marked_ready_with_blockers`);
    }
  }

  const retrievabilityBlockers: string[] = [];
  if (!snapshot.digests.sevenColumnSha256 || !snapshot.digests.printIdsSha256) {
    retrievabilityBlockers.push("missing_snapshot_digests");
  }

  const gates: HandoffGateResult[] = [
    {
      gate: "source",
      passed: sourceBlockers.length === 0,
      evidence: `records=${snapshot.records.length}, printIdsSha256=${snapshot.digests.printIdsSha256.slice(0, 12)}`,
      blockers: sourceBlockers,
    },
    {
      gate: "archive",
      passed: archiveBlockers.length === 0,
      evidence: `prints=${catalog.totalPrints}, rawSlots=${catalog.totalSlotRefs}, exactCatalog=${catalog.totalExactCatalogPositions}`,
      blockers: archiveBlockers,
    },
    {
      gate: "corrections",
      passed: correctionBlockers.length === 0,
      evidence: `checked all applied/invalidated/upstream-fixed decisions without unresolved conflicts`,
      blockers: correctionBlockers,
    },
    {
      gate: "relations",
      passed: relationBlockers.length === 0,
      evidence: `reverseEdges=${reverseDependencies.length}, ruleSignalUnion=${catalog.ruleSignalUnion.prints}/${catalog.ruleSignalUnion.names}`,
      blockers: relationBlockers,
    },
    {
      gate: "correctness",
      passed: correctnessBlockers.length === 0,
      evidence: `incrementalEquivalenceVerified=${String(incrementalEquivalenceVerified)}`,
      blockers: correctnessBlockers,
    },
    {
      gate: "isolation",
      passed: isolationBlockers.length === 0,
      evidence: `ready=${archives.filter((a) => a.dataAvailability === "ready_for_authoring").length}, reviewOrReject=${archives.filter((a) => a.dataAvailability === "review_or_reject_only").length}`,
      blockers: isolationBlockers,
    },
    {
      gate: "retrievability",
      passed: retrievabilityBlockers.length === 0,
      evidence: `immutable snapshotId=${snapshot.sourceSnapshotId}`,
      blockers: retrievabilityBlockers,
    },
  ];

  const batchIntegrity: BatchIntegrityVerdict =
    sourceBlockers.length === 0 && archiveBlockers.length === 0 ? "valid" : "invalid_stopped";

  return { batchIntegrity, gates };
}
