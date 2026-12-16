import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runCardPipeline } from "../src/index.js";

const DEFAULT_LOCAL_DB =
  process.env["OPD_SOURCE_SQLITE"] ??
  "C:/Users/zhang/Desktop/Projects/FullStack/serene-grace/server/data/cards.sqlite3";

const MATRIX_09_PATH = path.resolve(
  import.meta.dirname,
  "../../../docs/specs/battle-rules/data/09-rule-coverage.json",
);

const HAS_LOCAL_DB = fs.existsSync(DEFAULT_LOCAL_DB);

describe.skipIf(!HAS_LOCAL_DB)(
  "Spec 13 Real SQLite Full-Snapshot Baseline Reconciliation (21,696 prints)",
  () => {
    const result = runCardPipeline({
      sqlitePath: DEFAULT_LOCAL_DB,
      matrix09Path: MATRIX_09_PATH,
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

    it("reproduces all 3 exact SHA-256 baseline digests from Spec 13 Appendix 1 §5", () => {
      expect(result.snapshot.digests.printIdsSha256).toBe(
        "9616cf3989d7efc2e970893944c7741885d5aac168b3aae2ff0bb67001ac292b",
      );
      expect(result.snapshot.digests.projection09Sha256).toBe(
        "ec8ec0e78deaf002a9c8e722985a79699727ca54cec91c9657b0fb01aaee6304",
      );
      expect(result.snapshot.digests.sevenColumnSha256).toBe(
        "ee423321b07620891d9b6336c661d1e2974b6d8a44a24a2f5c6cff1d8552d4df",
      );
    });

    it("reconciles exact 21,696 prints, 2,736 raw / 2,735 loose names, 34,689 raw slots, and 9,378 catalog positions", () => {
      const c = result.catalog;
      expect(c.totalPrints).toBe(21_696);
      expect(c.totalRawNames).toBe(2_736);
      expect(c.totalLooseNames).toBe(2_735);
      expect(c.totalSlotRefs).toBe(34_689);

      expect(c.byKind.E).toEqual({
        slotRefs: 17_202,
        distinctCatalogKeys: 5_393,
        printCount: 13_334,
        rawNameCount: 1_861,
      });
      expect(c.byKind.D).toEqual({
        slotRefs: 8_633,
        distinctCatalogKeys: 2_090,
        printCount: 7_747,
        rawNameCount: 1_122,
      });
      expect(c.byKind.F).toEqual({
        slotRefs: 3_606,
        distinctCatalogKeys: 993,
        printCount: 3_598,
        rawNameCount: 769,
      });
      expect(c.byKind.T).toEqual({
        slotRefs: 4_585,
        distinctCatalogKeys: 795,
        printCount: 4_585,
        rawNameCount: 733,
      });
      expect(c.byKind.N).toEqual({
        slotRefs: 201,
        distinctCatalogKeys: 54,
        printCount: 201,
        rawNameCount: 51,
      });
      expect(c.byKind.B).toEqual({
        slotRefs: 366,
        distinctCatalogKeys: 9,
        printCount: 366,
        rawNameCount: 9,
      });
      expect(c.byKind.V).toEqual({
        slotRefs: 96,
        distinctCatalogKeys: 44,
        printCount: 96,
        rawNameCount: 36,
      });
      expect(c.totalExactCatalogPositions).toBe(9_378);
    });

    it("matches Trainer subtype counts, 4 reclassifications, 4 glued prefixes, 795/792 body pairs, and 12402 exact spans", () => {
      const c = result.catalog;
      expect(c.trainerSubtypeCounts).toEqual({
        supporter: 2_026,
        item: 1_680,
        pokemon_tool: 574,
        stadium: 304,
        unclassified: 1,
      });
      expect(c.trainerReclassifiedPrints).toEqual([12_401, 12_402, 12_404, 12_405]);
      expect(c.trainerGluedPrefixPrints).toEqual([12_402, 12_405, 12_471, 12_473]);
      expect(c.trainerLegacyBodyPairs).toBe(795);
      expect(c.trainerCleanBodyPairs).toBe(792);

      // Exact codepoint audit of 12402 打空保险 (Spec 13 App 3 §4.1)
      const arch12402 = result.archiveById.get(12_402)!;
      expect(arch12402.trainer!.adoptedSubtype).toBe("pokemon_tool");
      const spans = arch12402.trainer!.segments.map((s) => [s.span.start, s.span.end, s.role]);
      expect(spans).toEqual([
        [0, 47, "legacy_tool_attach_boilerplate"],
        [47, 48, "separator"],
        [48, 116, "proprietary_body"],
        [116, 118, "separator"],
        [118, 135, "legacy_item_boilerplate"],
      ]);
    });

    it("matches Attack breakdown, Basic Energy derivation, and 19 base-field anomalies", () => {
      const c = result.catalog;
      expect(c.attackTextlessBreakdown).toEqual({
        numericWithCost: 8_602,
        numericMissingCost: 12,
        placeholder: 16,
        namedNoDamage: 3,
      });
      expect(c.attackDamageBreakdown).toEqual({
        number: 16_591,
        plus: 2_848,
        times: 1_552,
        minus: 52,
        sentinel: 4_792,
        invalid: 0,
      });
      expect(c.attackMissingCostTotal).toBe(217);
      expect(c.basicEnergyCounts).toEqual({
        total: 366,
        rawAttribute: 96,
        derivedByName: 270,
        conflict: 0,
      });
      expect(c.baseFieldAnomalies.partialWeaknessPrints).toHaveLength(18);
      expect(c.baseFieldAnomalies.missingRetreatPrints).toEqual([13_927]);
      expect(c.baseFieldAnomalies.emptyResistanceFormulaPrints).toEqual([3_610]);
    });

    it("matches 09-rule-coverage.json 100% member-for-member on all 21,696 prints, slots, R01–R17, and multi-text audit", () => {
      expect(result.matrix09Check).not.toBeNull();
      const m = result.matrix09Check!;
      expect(m.matchedPrints).toBe(true);
      expect(m.matchedTotalSlots).toBe(true);
      expect(m.slotCountMismatches).toEqual([]);
      expect(m.matchedRuleSignalSets).toBe(true);
      expect(m.ruleSignalMismatches).toEqual([]);
      expect(result.catalog.ruleSignalUnion).toEqual({
        prints: 2_767,
        names: 804,
        multiSignalPrints: 81,
        multiSignalNames: 19,
      });
      expect(m.multiTextParentsTotal).toBe(45);
      expect(m.multiTextRepVsDisplayMismatchGroups).toBe(22);
      expect(m.multiTextAffectedPrintsIfParentApplied).toBe(242);
    });

    it("passes all 7 Handoff Gates while keeping ruleAdmission deferred to Spec 12", () => {
      expect(result.batchIntegrity).toBe("valid");
      expect(result.canHandoff).toBe(true);
      expect(result.manifest.verdicts.ruleAdmission).toBe("deferred_to_spec_12");
      expect(result.gates.every((g) => g.passed)).toBe(true);
    });
  },
);
