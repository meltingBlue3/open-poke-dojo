import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { compileEligibility, policySchema, type Policy, type PrintFacts } from "../src/index.js";

const policies = policySchema
  .array()
  .parse(
    JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, "../../../content/source/eligibility/policies.json"),
        "utf8",
      ),
    ),
  );
const expanded = policies.find(
  (p) => p.id === "cn-expanded-official" && p.revision === "cn-20261116-r2",
)!;
const on = expanded.window.from;
const citation = {
  uri: "urn:test:eligibility:boundary",
  revision: "1",
  locator: "Synthetic print; no real card receives these facts",
};
const example = (overrides: Partial<PrintFacts> = {}): PrintFacts => ({
  key: "fixture:one",
  revision: "facts-1",
  region: "CN",
  language: "zh-CN",
  evidence: [citation],
  name: "验例",
  product: "fixture",
  number: "001/099",
  series: "未核系列",
  mark: null,
  release: { kind: "on", date: on, evidence: citation },
  ...overrides,
});
function assess(
  p: PrintFacts,
  policy: Policy = expanded,
  date = on,
  mode: "practice" | "tournament" = "tournament",
) {
  return compileEligibility(policy, [p])(p.key, date, mode);
}

describe("the checked CN Expanded revision", () => {
  test.each("ABCDEFGHIJ".split(""))(
    "mark %s needs a qualifying series or a qualifying product",
    (mark) => {
      const p = example({ mark });
      expect(assess(p).decision.verdict).toBe("unknown");
      expect(assess({ ...p, series: "朱&紫" }).decision.verdict).toBe("legal");
      expect(assess({ ...p, product: "30thC" }).decision.clauseIds).toContain("marked-30thc");
    },
  );
  test("no mark on an eligible promo, an unlisted number and a known non-qualifying anniversary print stay distinct", () => {
    expect(assess(example({ product: "PROMO", number: "002/30th-P" })).decision).toMatchObject({
      verdict: "legal",
      clauseIds: ["anniversary-promo"],
    });
    expect(assess(example({ product: "PROMO", number: "2/30th-P" })).decision.reason).toBe(
      "allow_list_partial",
    );
    expect(assess(example({ product: "30thC" })).decision.verdict).toBe("unknown");
    expect(assess(example({ product: "30thDC" })).decision.verdict).toBe("legal");
  });
  test("partial old-print evidence is name AND product AND complete number", () => {
    const p = example({ name: "高级球", product: "CSM1DC", number: "249/324" });
    expect(assess(p).decision.clauseIds).toEqual(["ultra-ball-confirmed-sm-print"]);
    for (const delta of [{ name: "超级球" }, { product: "CSM1cC" }, { number: "209/151" }])
      expect(assess({ ...p, ...delta }).decision.verdict).toBe("unknown");
  });
  test("name bans and an ability-specific ban use the published three entries, not card art", () => {
    for (const name of ["全满药", "阿塞萝拉"])
      expect(assess(example({ name, series: "太阳&月亮" })).decision.reason).toBe("banned");
    const p = example({ name: "玛夏多", series: "太阳&月亮" });
    expect(assess(p).decision).toMatchObject({
      verdict: "unknown",
      reason: "possible_ban",
      missing: ["abilities"],
    });
    expect(
      assess({ ...p, abilities: { observed: ["其他"], complete: false } }).decision.verdict,
    ).toBe("unknown");
    expect(
      assess({ ...p, abilities: { observed: ["破罐破摔"], complete: false } }).decision.verdict,
    ).toBe("illegal");
    expect(assess({ ...p, abilities: { observed: [], complete: true } }).decision.verdict).toBe(
      "legal",
    );
  });
  test("a version-specific corrected mark is not a blanket Expanded ban", () => {
    const era = policies.find((v) => v.id === "dojo-source-tag-team-cde")!;
    const p = example({
      name: "天空之柱",
      product: "CSM2DC",
      number: "339/342",
      mark: "C",
      series: "太阳&月亮",
      release: { kind: "by", date: era.window.from, evidence: citation },
    });
    expect(assess(p, era, era.window.from).decision.clauseIds).toContain(
      "sky-pillar-mark-correction",
    );
    expect(assess(p).decision.verdict).toBe("legal");
  });
});

test("release on/by and the catalogue sale boundary are evaluated independently", () => {
  const policy = { ...expanded, window: { from: "2026-11-15", until: "2026-11-17" } };
  const p = example({ product: "30thDC" }),
    prior = "2026-11-15";
  expect(assess(p, policy, prior).decision.reason).toBe("not_yet_released");
  expect(assess(p, policy).decision.verdict).toBe("legal");
  const by = { ...p, release: { kind: "by" as const, date: on, evidence: citation } };
  expect(assess(by, policy, prior).decision).toMatchObject({
    verdict: "unknown",
    missing: ["release"],
  });
  expect(assess(by, policy).decision.verdict).toBe("legal");
  const catalog = {
    ...p,
    release: undefined,
    practiceProduct: { saleOn: on, completeAbilities: false, evidence: [citation] },
  };
  expect(assess(catalog, policy, prior, "practice").decision.reason).toBe(
    "before_practice_product_sale",
  );
  expect(assess(catalog, policy, on, "practice")).toMatchObject({
    decision: { reason: "reviewed_product_practice" },
    physicalEligibility: { verdict: "unknown", missing: ["release"] },
  });
});
test("a partial allow catalogue or unreviewed ban inventory reports the missing evidence", () => {
  expect(assess(example()).decision).toMatchObject({
    verdict: "unknown",
    missing: ["allowCoverage"],
  });
  expect(
    assess(example({ series: "朱&紫" }), { ...expanded, banCoverage: "partial" }).decision,
  ).toMatchObject({ verdict: "unknown", missing: ["banCoverage"] });
});
