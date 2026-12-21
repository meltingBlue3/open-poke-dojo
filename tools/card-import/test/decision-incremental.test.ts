import { expect, it } from "vitest";
import { buildLineage } from "../src/lineage.js";
import { cleanSinglePrint } from "../src/cleaning.js";
import {
  applyDecisionsToPrint,
  buildReviewIssues,
  DEFAULT_AUDITED_DECISIONS,
} from "../src/decisions.js";
import { freezeSourceSnapshot } from "../src/snapshot.js";
import { readersOfFact, buildReverseDependencies, sameDependencies } from "../src/dependencies.js";
import { compareFullAndIncremental, planAndExecuteIncremental } from "../src/incremental.js";
import type { CorrectionDecision, RawCardRow, SourceScopeDeclaration } from "../src/types.js";
import {
  attestedFixture,
  gxRow,
  insuranceRow,
  missingRetreatRow,
  readerRow,
} from "./decision-fixtures.js";
const scope: SourceScopeDeclaration = {
  sourceSystem: "wishlab-sqlite",
  dataset: "cards",
  region: "CN",
  language: "zh-CN",
  scopeKind: "full_snapshot",
  completeCredential: true,
  effectiveAt: "2026-12-01T00:00:00Z",
};
const gx = DEFAULT_AUDITED_DECISIONS[1]!;
function rebuild(
  rows: RawCardRow[],
  decisions: readonly CorrectionDecision[] = DEFAULT_AUDITED_DECISIONS,
) {
  const snapshot = freezeSourceSnapshot(rows, attestedFixture(scope, rows));
  const archives = snapshot.records.map((r) =>
    applyDecisionsToPrint(r, cleanSinglePrint(r), decisions, scope),
  );
  return {
    archives,
    snapshot,
    archiveById: new Map(archives.map((a) => [a.printId, a])),
    reverseDependencies: buildReverseDependencies(archives),
    matrix09Check: null,
  };
}
function change(row: RawCardRow, fn: (detail: Record<string, unknown>) => void) {
  const obj = JSON.parse(row.detail_json!) as Record<string, unknown>;
  fn(obj);
  return { ...row, detail_json: JSON.stringify(obj) };
}
it("restores a reviewed zero cost without converting other missing costs to free attacks", () => {
  const attack = {
    abilityName: "痒痒花粉",
    abilityText: "在下一个对手的回合，对手无法从手牌使出物品。",
    abilityDamage: "10",
  };
  const source = { id: 19600, cardType: "1", commodityCode: "CSV9.5C", yorenCode: "P0406" };
  const row: RawCardRow = {
    ...gxRow(),
    id: 19600,
    name: "含羞苞",
    commodity_code: source.commodityCode,
    yoren_code: source.yorenCode,
    list_json: JSON.stringify({ ...source, name: "含羞苞" }),
    detail_json: JSON.stringify({
      ...source,
      cardName: "含羞苞",
      collectionNumber: "004/208",
      cardTypeText: "宝可梦",
      evolveText: "基础",
      hp: 30,
      attribute: "1",
      retreatCost: 0,
      regulationMarkText: "H",
      weaknessType: "2",
      weaknessFormula: "×2",
      abilityItemList: [attack],
    }),
  };
  const inspect = (
    record: RawCardRow,
    decisions: readonly CorrectionDecision[] = DEFAULT_AUDITED_DECISIONS,
  ) => {
    const { archives, snapshot } = rebuild([record], decisions);
    const a = archives[0]!;
    return { archive: a, slot: buildLineage(snapshot.records[0]!, a).slots[0]! };
  };
  const ok = inspect(row);
  expect(ok.archive.availabilityBlockers).toEqual([]);
  expect(ok.archive.rawSlots[0]?.cost).toMatchObject({
    missingness: "missing_key",
    parseComplete: false,
  });
  expect(ok.slot).toMatchObject({ cost: [], fields: { abilityCost: { state: "missing_key" } } });
  for (const altered of [
    inspect(row, []),
    inspect(
      change(row, (d) => {
        d["collectionNumber"] = "005/208";
      }),
    ),
    inspect(
      change(row, (d) => {
        d["abilityItemList"] = [{ ...attack, abilityDamage: "20" }];
      }),
    ),
    inspect(
      change(row, (d) => {
        d["abilityItemList"] = [{ ...attack, abilityText: "异文" }];
      }),
    ),
    inspect(
      change(row, (d) => {
        d["abilityItemList"] = [{ ...attack, abilityCost: null }];
      }),
    ),
  ]) {
    expect(altered.archive.availabilityBlockers).toContain("attack_missing_cost@19600:E:1");
    expect(altered.slot).not.toHaveProperty("cost");
  }
  expect(
    inspect(
      change(row, (d) => {
        d["abilityItemList"] = [{ ...attack, abilityCost: "1,11" }];
      }),
    ).slot,
  ).toMatchObject({ cost: [1, 11] });
});
it("matches the reviewed GX position, name, text, damage and exact cost independently", () => {
  const a = rebuild([gxRow()]).archives[0]!;
  expect(a.decisionApplications[0]).toMatchObject({
    outcome: "applied",
    slotKey: "1716:E:3",
    rawValue: "6,6,11,12",
    adoptedValue: { baseRequired: [6, 6, 11], extraCondition: { additionalEnergyUnits: 1 } },
  });
  for (const field of ["abilityName", "abilityText", "abilityDamage", "abilityCost"]) {
    const row = change(gxRow(), (d) => {
      const attacks = d["abilityItemList"] as Record<string, unknown>[];
      [attacks[0]![field], attacks[2]![field]] = [attacks[2]![field], attacks[0]![field]];
    });
    expect(rebuild([row]).archives[0]!.decisionApplications[0]?.outcome).toBe(
      "invalidated_raw_changed",
    );
  }
});
it("refuses mixed identity records before binding an attack", () => {
  const a = rebuild([
    change(gxRow(), (d) => {
      d["id"] = 1938;
    }),
  ]).archives[0]!;
  expect(a.rawSlots).toEqual([]);
  expect(a.decisionApplications[0]?.outcome).toBe("rejected_identity_mismatch");
  expect(buildReverseDependencies([a])).toEqual([]);
});
it("only current, applicable replacements can supersede", () => {
  for (const override of [
    { region: "JP" },
    { printIds: [1938] },
    { effectiveFrom: "2027-01-01T00:00:00Z" },
  ]) {
    const replacement = {
      ...gx,
      decisionId: "replacement",
      supersedesDecisionId: gx.decisionId,
      scope: { ...gx.scope, ...override },
    };
    const a = rebuild([gxRow()], [replacement, gx]).archives[0]!;
    expect(a.decisionApplications).toContainEqual(
      expect.objectContaining({ decisionId: gx.decisionId, outcome: "applied" }),
    );
  }
});
it("requires both original tool sentences and an active approval", () => {
  const raw = insuranceRow();
  expect(rebuild([raw]).archives[0]!.decisionApplications[0]?.outcome).toBe("applied");
  const truncated = change(raw, (d) => {
    d["ruleText"] = String(d["ruleText"]).split("\n\n")[0];
  });
  for (const a of [rebuild([truncated]).archives[0]!, rebuild([raw], []).archives[0]!]) {
    expect(a.trainer?.adoptedSubtype).not.toBe("pokemon_tool");
    expect(a.dataAvailability).toBe("review_or_reject_only");
  }
});
const supplement: CorrectionDecision = {
  ...gx,
  decisionId: "test-retreat",
  scope: { ...DEFAULT_AUDITED_DECISIONS[0]!.scope, printIds: [13927] },
  precondition: {
    expectedCardName: "皮卡丘",
    expectedCardType: "1",
    fieldPath: "detail.retreatCost",
    expectedRawValue: null,
    expectedMissingness: "missing_key",
  },
  actionType: "supplement_base_field",
  adoptedValue: 2,
  evidence: "synthetic test only",
};
it("updates the adopted fact and exact issue without erasing original missingness", () => {
  const a = rebuild([missingRetreatRow()], [supplement]).archives[0]!;
  expect(a.baseFacts).toMatchObject({ retreatCost: 2, retreatMissingness: "missing_key" });
  expect(buildReviewIssues([a])).toContainEqual(
    expect.objectContaining({ code: "missing_retreat_cost", status: "resolved_by_decision" }),
  );
  const restricted = rebuild(
    [gxRow()],
    [
      gx,
      {
        ...supplement,
        decisionId: "restricted",
        actionType: "keep_raw_and_restrict",
        scope: { ...supplement.scope, printIds: [1716] },
        precondition: { fieldPath: "detail.cardName", expectedRawValue: "玛夏多&怪力GX" },
      },
    ],
  ).archives[0]!;
  expect(restricted.dataAvailability).toBe("review_or_reject_only");
});
it("invalidates withdrawn, revised and narrowed decisions at a fixed date", () => {
  const previous = rebuild([gxRow()]);
  for (const decisions of [
    [],
    [{ ...gx, revision: 2 }],
    [{ ...gx, scope: { ...gx.scope, effectiveTo: scope.effectiveAt } }],
  ]) {
    const target = rebuild([gxRow()], decisions);
    const inc = planAndExecuteIncremental({ previous, nextSnapshot: target.snapshot, decisions });
    expect(inc.changes.recomputedPrintIds).toEqual([1716]);
    expect(
      compareFullAndIncremental(
        target.archives,
        target.reverseDependencies,
        inc.archives,
        inc.reverseDependencies,
      ).equivalent,
    ).toBe(true);
  }
  expect(previous.archives[0]!.dataAvailability).toBe("ready_for_authoring");
});
it("reports the concrete retreat reader, detects condition substitutions and propagates membership changes", () => {
  const previous = rebuild([missingRetreatRow(), readerRow()]);
  const inc = planAndExecuteIncremental({
    previous,
    nextSnapshot: previous.snapshot,
    decisions: [supplement],
  });
  const edge = inc.changes.affectedReaders.find(
    (e) => e.readerSlotKey === "15283:E:1" && e.factKey === "retreat_cost",
  )!;
  expect(edge.condition).toContain("撤退");
  expect(inc.changes.affectedByReverseDepsPrintIds).toContain(15283);
  expect(sameDependencies([edge], [{ ...edge, condition: "other" }])).toBe(false);
  expect(sameDependencies([edge], [])).toBe(false);
  const other = change(missingRetreatRow(), (d) => {
    d["id"] = 99999;
  });
  const added = { ...other, id: 99999, list_json: other.list_json.replace("13927", "99999") };
  const one = rebuild([missingRetreatRow()]);
  const two = rebuild([missingRetreatRow(), added]);
  for (const [before, after] of [
    [one, two],
    [two, one],
  ] as const) {
    expect(
      planAndExecuteIncremental({ previous: before, nextSnapshot: after.snapshot, decisions: [] })
        .changes.affectedByReverseDepsPrintIds,
    ).toContain(13927);
  }
});

it("reuses rule facts for JSON image changes, but never after a rules change or coverage loss", () => {
  const previous = rebuild([gxRow(), insuranceRow()]);
  const row = change(gxRow(), (d) => {
    d["imgUrl"] = "https://example.org/updated.png";
  });
  const list = JSON.parse(row.list_json) as Record<string, unknown>;
  const target = rebuild([
    { ...row, list_json: JSON.stringify({ ...list, cdnImgUrl: "https://example.org/changed" }) },
    insuranceRow(),
  ]);
  const params = { previous, nextSnapshot: target.snapshot, decisions: DEFAULT_AUDITED_DECISIONS };
  const inc = planAndExecuteIncremental(params);
  expect(inc.changes.displayOnlyChangedPrintIds).toEqual([1716]);
  expect(inc.changes.reusedPrintIds).toContain(1716);
  expect(target.snapshot.digests.sevenColumnSha256).not.toBe(
    previous.snapshot.digests.sevenColumnSha256,
  );
  expect(
    compareFullAndIncremental(
      target.archives,
      target.reverseDependencies,
      inc.archives,
      inc.reverseDependencies,
    ).equivalent,
  ).toBe(true);
  expect(
    planAndExecuteIncremental({ ...params, rulesOrDictionaryChanged: true }).changes.reusedPrintIds,
  ).toEqual([]);
  const single = rebuild([gxRow()]).snapshot;
  for (const nextSnapshot of [
    freezeSourceSnapshot([gxRow()], scope),
    freezeSourceSnapshot([gxRow()], { ...single.scope, sourceSystem: "another-source" }),
  ]) {
    const { changes } = planAndExecuteIncremental({ ...params, nextSnapshot });
    expect(changes.reusedPrintIds).toEqual([]);
    expect(changes.absentUnconfirmedPrintIds).toEqual([12402]);
    expect(changes.withdrawnPrintIds).toEqual([]);
  }
});

it("joins the changed source to E1351 only through the reviewed attack and keeps matrix relations", () => {
  const { archives } = rebuild([missingRetreatRow(), readerRow(), insuranceRow()]);
  const member = { refs: ["test-candidate"], differences: [], rawDifferences: [], parentId: null };
  const edges = buildReverseDependencies(archives, {
    "15283:E:1": { ...member, memberId: "E1351", expectedId: "E1351" },
    "12402:T:1": { ...member, memberId: "T0570.1", expectedId: "T0570.1", parentId: "T0570" },
  });
  const readers = readersOfFact(edges, 13927, "retreat_cost");
  expect(readers).toEqual([
    expect.objectContaining({
      sourcePrintId: 13927,
      factKey: "missing",
      readerPrintId: 15283,
      readerSlotKey: "15283:E:1",
      readerRef: "E1351",
    }),
  ]);
  expect(edges).toContainEqual(
    expect.objectContaining({
      readerKind: "matrix_candidate",
      factKey: "15283:E:1",
      readerRef: "test-candidate",
    }),
  );
  expect(edges).toContainEqual(
    expect.objectContaining({
      factKind: "multi_text_parent",
      factKey: "T0570.1",
      readerRef: "T0570",
    }),
  );
});
it("deduplicates unchanged observations across batches, revising altered evidence and approvals", () => {
  const raw = missingRetreatRow();
  const a = rebuild([raw]).archives[0]!;
  const b = rebuild([{ ...raw, image_url: "updated" }]).archives[0]!;
  const c = rebuild(
    [
      change(raw, (d) => {
        d["retreatCost"] = null;
      }),
    ],
    [supplement],
  ).archives[0]!;
  const fixed = rebuild([raw], [supplement]).archives[0]!;
  const issues = buildReviewIssues([a, b, c, fixed]).filter(
    (i) => i.code === "missing_retreat_cost",
  );
  expect(issues.map((i) => i.status).sort()).toEqual(["open", "open", "resolved_by_decision"]);
  expect(c.baseFacts.retreatCost).toBeNull();
});
it("accepts one applicable replacement, refuses cycles and preserves an upstream fix", () => {
  const raw = missingRetreatRow();
  const newDecision = {
    ...supplement,
    decisionId: "later",
    adoptedValue: 1,
    supersedesDecisionId: supplement.decisionId,
  };
  const replaced = rebuild([raw], [supplement, newDecision]).archives[0]!;
  expect(replaced.baseFacts.retreatCost).toBe(1);
  expect(replaced.decisionApplications.map((a) => a.outcome)).toEqual(["superseded", "applied"]);
  const cycle = rebuild([raw], [{ ...supplement, supersedesDecisionId: "later" }, newDecision])
    .archives[0]!;
  expect(cycle.baseFacts.retreatCost).toBeNull();
  expect(cycle.decisionApplications.map((a) => a.outcome)).toEqual([
    "conflict_unresolved",
    "conflict_unresolved",
  ]);
  const fixed = rebuild(
    [
      change(raw, (d) => {
        d["retreatCost"] = 2;
      }),
    ],
    [supplement],
  ).archives[0]!;
  expect(fixed.decisionApplications[0]?.outcome).toBe("not_needed_upstream_fixed");
});
it("honors an explicit trainer slot and rejects orders outside the reviewed target", () => {
  const tool = DEFAULT_AUDITED_DECISIONS[0]!;
  function application(slotOrder: number) {
    const decision = { ...tool, scope: { ...tool.scope, slotOrder } };
    return rebuild([insuranceRow()], [decision]).archives[0]!;
  }
  expect(application(1).decisionApplications[0]?.outcome).toBe("applied");
  for (const order of [0, 2, 99]) {
    const a = application(order);
    expect(a.decisionApplications[0]?.outcome).toBe("rejected_forbidden_scope");
    expect(a.trainer?.adoptedSubtype).toBe("unclassified");
    expect(a.dataAvailability).toBe("review_or_reject_only");
  }
});

it("confirms only a missing Tool header on its reviewed print, leaving the original evidence and other blocks intact", () => {
  const source = { id: 22164, cardType: "2", commodityCode: "CSVH6aC", yorenCode: "Y1347" };
  const name = "招式学习器 进化";
  const ruleText =
    "身上放有这张卡牌的宝可梦，可以使用这张卡牌上的招式。[需要满足使用招式所需能量。]\n放于宝可梦身上的这张卡牌，将在自己的回合结束时被放于弃牌区。|选择自己最多2只备战宝可梦，从自己牌库中选择从该宝可梦进化而来的卡牌各1张，各放于其身上进行进化。并重洗牌库。|在自己的回合可以将任意张宝可梦道具卡，放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡，并保持附加状态。";
  const row: RawCardRow = {
    ...insuranceRow(),
    id: source.id,
    name,
    commodity_code: source.commodityCode,
    yoren_code: source.yorenCode,
    list_json: JSON.stringify({ ...source, name }),
    detail_json: JSON.stringify({
      ...source,
      cardName: name,
      cardTypeText: "训练家",
      collectionNumber: "017/023",
      regulationMarkText: "G",
      trainerType: "4",
      trainerTypeText: "宝可梦道具",
      ruleText,
    }),
  };
  function inspect(
    record: RawCardRow,
    decisions: readonly CorrectionDecision[] = DEFAULT_AUDITED_DECISIONS,
  ) {
    const { archives, snapshot } = rebuild([record], decisions);
    const archive = archives[0]!;
    return { archive, grant: buildLineage(snapshot.records[0]!, archive).grants[0] };
  }
  const { archive, grant } = inspect(row);
  expect(archive.availabilityBlockers).toEqual([]);
  expect(archive.findings.some((f) => f.code === "incomplete_grant")).toBe(true);
  expect(archive.rawSlots[0]?.rawText).toBe(ruleText);
  expect(archive.decisionApplications).toMatchObject([
    {
      slotKey: "22164:T:1",
      fieldPath: "detail.ruleText",
      outcome: "applied",
      rawValue: ruleText,
      adoptedValue: { name: "进化", cost: [11] },
    },
  ]);
  expect(grant).toMatchObject({
    name: null,
    symbols: null,
    title: null,
    adoptedAttack: { name: "进化", cost: [11] },
  });
  const decision = DEFAULT_AUDITED_DECISIONS.find((d) => d.scope.printIds.includes(22164))!;
  for (const invalid of [
    inspect(row, []),
    inspect(row, [{ ...decision, status: "revoked" }]),
    inspect(row, [{ ...decision, scope: { ...decision.scope, slotOrder: 2 } }]),
    inspect(row, [{ ...decision, adoptedValue: { name: "进化", cost: [] } }]),
    inspect(
      change(row, (d) => {
        d["collectionNumber"] = "018/023";
      }),
    ),
    inspect(
      change(row, (d) => {
        d["ruleText"] = ruleText.replace("最多2只", "最多1只");
      }),
    ),
  ]) {
    expect(invalid.archive.availabilityBlockers).toContain("incomplete_grant@22164:T:1");
    expect(invalid.grant).not.toHaveProperty("adoptedAttack");
  }
  const unrelated = inspect(row, [
    decision,
    {
      ...decision,
      decisionId: "other",
      actionType: "keep_raw_and_restrict",
      scope: {
        region: "CN",
        language: "zh-CN",
        printIds: [22164],
        effectiveFrom: "2026-12-01T00:00:00Z",
        effectiveTo: null,
      },
      precondition: { fieldPath: "detail.cardName", expectedRawValue: name },
      adoptedValue: "restricted",
    },
  ]);
  expect(unrelated.archive.availabilityBlockers).toEqual(["decision_restriction@detail.cardName"]);
});
