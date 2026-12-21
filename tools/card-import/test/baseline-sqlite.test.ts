import { isDeepStrictEqual } from "node:util";
import { lineBreakSearchKey } from "../src/text.js";
import { DEFAULT_AUDITED_DECISIONS } from "../src/decisions.js";
import { buildReverseDependencies } from "../src/dependencies.js";
import { planAndExecuteIncremental } from "../src/incremental.js";
import { freezeSourceSnapshot } from "../src/snapshot.js";
import type { RawCardRow, SourceScopeDeclaration, CorrectionDecision } from "../src/types.js";
import { attestedFixture } from "./decision-fixtures.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { classifyAndSegmentTrainer } from "../src/trainer.js";
import { crossCheckAgainstMatrix09 } from "../src/matrix.js";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { runCardPipeline } from "../src/index.js";

const sourcePath = process.env["OPD_SOURCE_SQLITE"]?.trim();

const MATRIX_09_PATH = path.resolve(
  import.meta.dirname,
  "../../../docs/specs/battle-rules/data/09-rule-coverage.json",
);

// Vitest evaluates suite factories even when a suite is skipped. Only open SQLite inside the hook.
describe.skipIf(!sourcePath)(
  "Spec 13 Real SQLite Full-Snapshot Baseline Reconciliation (21,696 prints)",
  () => {
    let result: ReturnType<typeof runCardPipeline>;
    beforeAll(() => {
      if (!sourcePath) throw new Error("OPD_SOURCE_SQLITE is required for baseline verification");
      result = runCardPipeline({
        sqlitePath: sourcePath,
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
    }, 90_000);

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
      const rawAttackDifferences = Object.values(m.slotMembers)
        .filter((slot) => slot.memberId?.startsWith("E"))
        .flatMap((slot) => slot.rawDifferences);
      expect(rawAttackDifferences.filter((s) => s.startsWith("name:"))).toHaveLength(5);
      expect(rawAttackDifferences.filter((s) => s.startsWith("text:"))).toHaveLength(23);
      expect(m.multiTextParentsTotal).toBe(45);
      expect(m.multiTextRepVsDisplayMismatchGroups).toBe(22);
      expect(m.multiTextAffectedPrintsIfParentApplied).toBe(242);
    });

    it("reconciles the independent 195-print review list, all five stadium forms and grant spans", () => {
      const audited: [number, string, string][] = [];
      const stadiumCounts = [0, 0, 0, 0, 0];
      const grantCounts: Record<string, number> = {};
      const missing: number[] = [];
      let oldTools = 0;
      const matrix = result.matrix09Check!;
      for (const a of result.archives) {
        if (!a.trainer) continue;
        const t = a.trainer;
        const slot = a.rawSlots.find((s) => s.kind === "T")!;
        const original = slot.rawText ?? "";
        const id = matrix.slotMembers[slot.slotKey]!.memberId!;
        if (!t.hasStandardSentence) missing.push(a.printId);
        if (t.matchedBoilerplateIds.includes("tool_legacy_attach")) {
          oldTools++;
          expect(t.adoptedSubtype).toBe("pokemon_tool");
        }
        if (t.adoptedSubtype === "stadium") {
          const clauses = t.segments.filter((s) => s.role === "stadium_boilerplate");
          expect(clauses, a.rawName).toHaveLength(1);
          const clause = clauses[0]!;
          const span = Array.from(original).slice(clause.span.start, clause.span.end).join("");
          expect(clause.rawText).toBe(span);
          const form = [
            "放到战斗区旁",
            "放于战斗场旁",
            "在自己的回合,只可以将1张竞技场卡放置于战斗区旁",
            "在自己的回合只可以将1张竞技场卡放置于战斗区旁",
            "放到于战斗区旁",
          ].findIndex((fragment) => span.normalize("NFKC").replace(/\s/gu, "").includes(fragment));
          expect(form).toBeGreaterThanOrEqual(0);
          expect(clause.matchedRuleId).toBe(`stadium_v${form + 1}`);
          stadiumCounts[form] = stadiumCounts[form]! + 1;
          if (form === 1) audited.push([a.printId, id, "stadium_v2"]);
        }
        for (const g of a.grantedPowers) {
          expect(g.sourceSlotKey).toBe(slot.slotKey);
          expect(g.authorization.rawText).toContain("使用");
          expect(g.effect).not.toBeNull();
          expect(g.name === null).toBe(a.printId === 22164);
          for (const ev of [
            g.host,
            g.authorization,
            g.title,
            g.name,
            g.symbols,
            g.damage,
            g.requirements,
            g.effect,
            g.limit,
          ]) {
            if (ev)
              expect(Array.from(original).slice(ev.span.start, ev.span.end).join("")).toBe(
                ev.rawText,
              );
          }
          grantCounts[g.powerKind] = (grantCounts[g.powerKind] ?? 0) + 1;
          audited.push([a.printId, id, g.powerKind]);
        }
      }
      expect(stadiumCounts).toEqual([160, 133, 6, 4, 1]);
      expect(oldTools).toBe(307);
      expect(missing).toEqual([
        7184, 7185, 7186, 7327, 7328, 7329, 10298, 16820, 21279, 21280, 21281, 21282, 21283, 21284,
        21285, 21286, 21287, 21765,
      ]);
      expect(grantCounts).toEqual({ vstar_feature: 6, vstar_attack: 2, gx_attack: 6, attack: 48 });
      expect(result.archiveById.get(11000)!.grantedPowers[0]!.authorization.rawText).toContain(
        "【VSTAR】",
      );
      expect(audited).toHaveLength(195);
      // Independent Stage 0 CSV projection: [print ID, exact 09 ID, form/grant kind],
      // ordered by numeric print ID. 大地封印石 grants an attack, the other stones a feature.
      expect(
        createHash("sha256")
          .update(JSON.stringify(audited.sort((a, b) => a[0] - b[0])))
          .digest("hex"),
      ).toBe("ca74d1bf8c2ea2187b36aa2f736e8fe00cb02ca64fb6fe7130f8f5e63a96b32a");
    });

    it("P08 P09 P10 keep separate exact positions while exposing narrow search similarities", () => {
      const get = (id: number) => result.archiveById.get(id)!;
      const exact = (id: number, kind: string) =>
        result.matrix09Check!.slotMembers[id + ":" + kind + ":1"]?.memberId;
      expect(get(22155).rawName).toBe("\u200c订购箱");
      expect(get(16340).rawName).toBe("订购箱");
      expect(get(22155).looseName).toBe(get(16340).looseName);
      expect([exact(22155, "T"), exact(16340, "T")]).toEqual(["T0474", "T0436"]);
      expect(get(135).commodityCode).toBe(get(336).commodityCode);
      expect(get(135).collectionNumber).toBe(get(336).collectionNumber);
      expect([exact(135, "F"), exact(336, "F")]).toEqual(["F0874", "F0875"]);
      const a = get(141).rawSlots.find((s) => s.kind === "F")!;
      const b = get(3645).rawSlots.find((s) => s.kind === "F")!;
      expect([exact(141, "F"), exact(3645, "F")]).toEqual(["F0458", "F0457"]);
      expect(a.rawText).toContain("\\n");
      expect(b.rawText).toContain("\n");
      expect(a.catalogSignature).not.toBe(b.catalogSignature);
      expect(lineBreakSearchKey(a.rawText!)).toBe(lineBreakSearchKey(b.rawText!));
    });

    it("P24 keeps all nine independent Prism Star clauses, including the mid-text clause on 579", () => {
      const prism = result.archives.filter((a) => a.trainer?.hasPrismStarBlock);
      expect(prism.map((a) => a.printId)).toEqual([245, 248, 578, 579, 580, 891, 1489, 1492, 1500]);
      for (const a of prism) {
        const parts = a.trainer!.segments;
        const blocks = parts.filter((s) => s.role === "prism_star_rule");
        expect(blocks).toHaveLength(1);
        expect(blocks[0]!.rawText).toContain("棱镜之星");
        expect(a.trainer!.proprietaryText).not.toContain(blocks[0]!.rawText);
        expect(parts.map((p) => p.rawText).join("")).toBe(
          a.rawSlots.find((s) => s.kind === "T")!.rawText,
        );
        const roles = parts.filter((s) => s.role !== "separator").map((s) => s.role);
        expect(roles.at(-1)).toBe(a.printId === 579 ? "stadium_boilerplate" : "prism_star_rule");
      }
    });

    it("P07 P10 P11 P12 P20 P21 localize corruption to the actual print, position and reverse member", () => {
      const get = (id: number) => result.archiveById.get(id)!;
      const before = result.matrix09Check!;
      expect(before.trustedBaseline).toBe(true);
      expect(before.matchedMembers).toBe(true);
      expect(new Set(Object.values(before.slotMembers).map((s) => s.memberId)).size).toBe(9378);
      expect(get(21782).rawName).not.toBe(get(22524).rawName);
      expect(get(141).rawSlots[2]!.rawText).toContain("\\n");
      const directory = JSON.parse(readFileSync(MATRIX_09_PATH, "utf8")) as {
        rows: { id: string; t: string }[];
      };
      const altered = result.archives.map((a) => {
        switch (a.printId) {
          case 21782:
            return { ...a, rawName: get(22524).rawName };
          case 141:
            return {
              ...a,
              rawSlots: a.rawSlots.map((s) =>
                s.kind === "F" ? { ...s, rawText: s.rawText!.replace("\\n", "\n") } : s,
              ),
            };
          case 13066:
            return { ...a, rawSlots: a.rawSlots.filter((s) => s.kind !== "F") };
          case 7566:
            return { ...a, rawSlots: a.rawSlots.slice(0, -1) };
          case 1716:
            return { ...a, rawSlots: [...a.rawSlots].reverse() };
          case 21787:
          case 16342:
            return {
              ...a,
              ruleSignals: a.ruleSignals.filter((s) => s.id !== "R06" && s.id !== "R13"),
            };
          case 881:
          case 8184:
          case 11954: {
            const parent = before.slotMembers[a.rawSlots[0]!.slotKey]!.parentId;
            const text = directory.rows.find((r) => r.id === parent)!.t;
            return {
              ...a,
              ...(a.trainer
                ? {
                    trainer: classifyAndSegmentTrainer(text, a.trainer.rawCode, a.trainer.rawLabel),
                  }
                : {}),
              rawSlots: a.rawSlots.map((s) => ({ ...s, rawText: text })),
            };
          }
          default:
            return a;
        }
      });
      const result09 = crossCheckAgainstMatrix09(altered, MATRIX_09_PATH);
      expect(result09.matchedMembers).toBe(false);
      expect(result09.matchedPrints).toBe(false);
      expect(result09.memberMismatches.some((s) => s.startsWith("print 21782:"))).toBe(true);
      expect(result09.slotCountMismatches).toHaveLength(2);
      expect(result09.slotMembers["13066:T:1"]?.memberId).toBe("T0481");
      expect(result09.ruleSignalMismatches).toEqual([
        "R13: missing print 16342",
        "R06: missing print 21787",
      ]);
      for (const id of [
        "F0974",
        "F0325",
        "F0458",
        "E0660",
        "E0766",
        "T0297.2",
        "T0570.2",
        "N0003.2",
      ]) {
        expect(result09.slotsByMember[id]?.length ?? 0, id).toBe(
          before.slotsByMember[id]!.length - 1,
        );
      }
      expect(result09.slotMembers["1716:E:3"]?.differences.join()).toContain("originalOrder");
    }, 30000);

    function compareTarget(
      rawRows: readonly RawCardRow[],
      scope: SourceScopeDeclaration,
      decisions: readonly CorrectionDecision[],
    ) {
      const full = runCardPipeline({ rawRows, scope, decisions, matrix09Path: MATRIX_09_PATH });
      const inc = planAndExecuteIncremental({
        previous: result,
        nextSnapshot: freezeSourceSnapshot(rawRows, scope),
        decisions,
      });
      // Never use full's 09 membership or edges as inputs to the incremental side.
      const matrix = crossCheckAgainstMatrix09(inc.archives, MATRIX_09_PATH);
      const edges = buildReverseDependencies(inc.archives, matrix.slotMembers);
      expect(inc.archives).toHaveLength(full.archives.length);
      expect(
        inc.archives
          .filter((a, i) => !isDeepStrictEqual(a, full.archives[i]))
          .map((a) => a.printId),
      ).toEqual([]);
      expect(isDeepStrictEqual(matrix, full.matrix09Check)).toBe(true);
      expect(isDeepStrictEqual(edges, full.reverseDependencies)).toBe(true);
      expect(isDeepStrictEqual(inc.issues, full.issues)).toBe(true);
      return { full, changes: inc.changes };
    }

    it("withdraws only E0766 at fixed source and time, matching a fresh full run", () => {
      const rows = result.snapshot.records.map((r) => r.row);
      const decisions = DEFAULT_AUDITED_DECISIONS.filter(
        (d) => d.actionType !== "interpret_cost_code12",
      );
      const { full, changes } = compareTarget(rows, result.snapshot.scope, decisions);
      const expected = [1716, 1938, 2800, 2890, 2891];
      expect(changes.continuingChangedPrintIds).toEqual(expected);
      expect(changes.reusedPrintIds.length).toBeGreaterThan(0);
      expect(
        full.archives
          .filter((a) => a.dataAvailability !== result.archiveById.get(a.printId)?.dataAvailability)
          .map((a) => a.printId),
      ).toEqual(expected);
      for (const id of expected)
        expect(full.archiveById.get(id)?.dataAvailability).toBe("review_or_reject_only");
    }, 180000);

    it("reconciles all nine Appendix 6 changes, preserving 12402 spans and the D0033 candidate group", () => {
      const rows = result.snapshot.records.map(({ row }) => {
        if (row.id !== 12402) return row;
        const detail = JSON.parse(row.detail_json!) as Record<string, unknown>;
        return {
          ...row,
          detail_json: JSON.stringify({
            ...detail,
            trainerType: "4",
            trainerTypeText: "宝可梦道具",
          }),
        };
      });
      const eevee = rows.find((r) => r.id === 209)!;
      const newId = (json: string | null) =>
        JSON.stringify({ ...(JSON.parse(json!) as Record<string, unknown>), id: 25000 });
      rows.push({
        ...eevee,
        id: 25000,
        detail_json: newId(eevee.detail_json),
        list_json: newId(eevee.list_json),
      });
      const { full, changes } = compareTarget(
        rows,
        attestedFixture(result.snapshot.scope, rows),
        DEFAULT_AUDITED_DECISIONS,
      );
      const totals = (batch: typeof result) => {
        const c = batch.catalog;
        const count = (code: string) =>
          batch.archives.filter((a) => a.trainer?.rawCode === code).length;
        return [
          c.totalPrints,
          c.totalRawNames,
          c.totalSlotRefs,
          c.byKind.D.slotRefs,
          count("1"),
          count("4"),
          c.trainerReclassifiedPrints.length,
          c.trainerSubtypeCounts.pokemon_tool,
          c.trainerGluedPrefixPrints.length,
        ];
      };
      expect(totals(result)).toEqual([21696, 2736, 34689, 8633, 1684, 570, 4, 574, 4]);
      expect(totals(full)).toEqual([21697, 2736, 34690, 8634, 1683, 571, 3, 574, 4]);
      expect(changes.addedPrintIds).toEqual([25000]);
      expect(changes.continuingChangedPrintIds).toEqual([12402]);
      const fixed = full.archiveById.get(12402)!;
      expect(fixed.trainer?.segments).toEqual(result.archiveById.get(12402)?.trainer?.segments);
      expect(fixed.decisionApplications[0]?.outcome).toBe("not_needed_upstream_fixed");
      expect(result.matrix09Check?.slotMembers["209:D:1"]?.memberId).toBe("D0033");
      expect(full.archiveById.get(25000)?.rawSlots[0]?.catalogSignature).toBe(
        result.archiveById.get(209)?.rawSlots[0]?.catalogSignature,
      );
      expect(full.matrix09Check?.addedPrints).toEqual([25000]);
    }, 180000);

    it("passes all 7 Handoff Gates while keeping ruleAdmission deferred to Spec 12", () => {
      expect(result.batchIntegrity).toBe("valid");
      expect(result.canHandoff).toBe(true);
      expect(result.manifest.verdicts.ruleAdmission).toBe("deferred_to_spec_12");
      expect(result.manifest.verdicts.readyForAuthoringPrints).toBe(21352);
      expect(result.manifest.verdicts.reviewOrRejectOnlyPrints).toBe(344);
      expect(result.archiveById.get(19600)).toMatchObject({
        availabilityBlockers: [],
        decisionApplications: [{ slotKey: "19600:E:1", outcome: "applied", adoptedValue: [] }],
      });
      const tm = result.archiveById.get(22164)!;
      expect(tm).toMatchObject({
        dataAvailability: "ready_for_authoring",
        availabilityBlockers: [],
        grantedPowers: [
          { name: null, title: null, symbols: null, adoptedAttack: { name: "进化", cost: [11] } },
        ],
        decisionApplications: [
          {
            slotKey: "22164:T:1",
            outcome: "applied",
            fieldPath: "detail.ruleText",
            adoptedValue: { name: "进化", cost: [11] },
          },
        ],
      });
      const missing = tm.findings.find((f) => f.code === "incomplete_grant")!;
      expect(tm.resolvedFindingKeys).toContain(missing.findingKey);
      expect(result.archiveById.get(19341)?.availabilityBlockers).toContain(
        "attack_missing_cost@19341:E:1",
      );
      for (const [id, code] of [
        [11161, "vmax_reward_text_anomaly"],
        [21287, "trainer_classification_conflict"],
      ] as const) {
        const a = result.archiveById.get(id)!;
        expect(a.dataAvailability).toBe("review_or_reject_only");
        expect(a.findings.map((f) => f.code)).toContain(code);
      }
      expect(result.identities.confirmedBatchId).toBeNull();
      expect(result.gates.every((g) => g.passed)).toBe(true);
    });
  },
);
