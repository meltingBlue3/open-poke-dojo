import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";
import { authoringSchema } from "../../../tools/card-content/src/membership-schema.js";

const root = new URL("../../../", import.meta.url);
const input = authoringSchema.parse(authoringInput(fileURLToPath(new URL("content/source", root))));
const { body } = deriveMembership(input, false);
const standard = body.formats.find((f) => f.id === "standard")!;

// W2-02 registers three specifically reviewed historical catalogue witnesses
// without expanding any published pool. A standard-bound gameplay identity
// alone does not authorize this historical registration in Standard.
// No general exemption for old marks, products, or witness links.
const historicalOnly = [
  {
    printId: "cn:9403",
    subjectId: "cn:21732",
    gameplayId: "GC-001605",
    number: "128/153",
    mark: "F",
    definitionId: "GC-001605.v1",
  },
  {
    printId: "cn:9410",
    subjectId: "cn:11943",
    gameplayId: "GC-001875",
    number: "135/153",
    mark: "F",
    definitionId: "GC-001875.v1",
  },
  {
    printId: "cn:9416",
    subjectId: "cn:21843",
    gameplayId: "GC-001731",
    number: "141/153",
    mark: "E",
    definitionId: "GC-001731.v1",
  },
] as const;

function missingStandardPrints(playableIds: readonly string[]) {
  const playable = new Set(playableIds);
  const bound = new Set(standard.effectiveDefinitions.map((b) => b.gameplayId));
  return body.prints
    .filter((p) => bound.has(p.gameplayId) && !playable.has(p.printId))
    .map((p) => `${p.gameplayId}:${p.printId}(${p.setCode ?? "?"} ${p.collectorNumber ?? "?"})`)
    .sort();
}
const reviewedMissing = historicalOnly
  .map((p) => `${p.gameplayId}:${p.printId}(CS5DC ${p.number})`)
  .sort();

test("every Standard-bound print is playable apart from the three specifically reviewed historical-only registrations", () => {
  expect(missingStandardPrints(standard.playablePrintIds)).toEqual(reviewedMissing);
});

test("a missing ordinary Standard reprint is still detected even if it shares the historical witness's gameplay identity", () => {
  // Simulate a regression without modifying the production registry or authoring lock.
  const playable = standard.playablePrintIds.filter((id) => id !== "cn:11943");
  const ordinary = body.prints.find((p) => p.printId === "cn:11943")!;
  expect(missingStandardPrints(playable)).toEqual(
    [
      ...reviewedMissing,
      `${ordinary.gameplayId}:${ordinary.printId}(${ordinary.setCode} ${ordinary.collectorNumber})`,
    ].sort(),
  );
});

test.each(historicalOnly)(
  "CS5DC $printId is a mounted historical practice witness, never a grant of Standard membership",
  (record) => {
    const { printId, subjectId, gameplayId, number, mark, definitionId } = record;
    const registered = body.prints.find((p) => p.printId === printId);
    expect(registered).toMatchObject({
      printId,
      gameplayId,
      setCode: "CS5DC",
      collectorNumber: number,
    });
    expect(
      body.prints.filter((p) => p.setCode === "CS5DC" && p.collectorNumber === number),
    ).toEqual([registered]);
    const witness = input.eligibility.facts.find((f) => f.printId === printId)!;
    const subject = input.eligibility.facts.find((f) => f.printId === subjectId)!;
    expect(witness).toMatchObject({
      gameplayId,
      facts: {
        product: "CS5DC",
        number,
        mark,
        practiceProduct: {
          saleOn: "2024-06-18",
          evidence: expect.arrayContaining([
            expect.objectContaining({
              uri: "urn:opd:practice-review:four-historical-eras",
              revision: "2",
            }),
          ]),
        },
        evidence: expect.arrayContaining([
          expect.objectContaining({
            uri: "urn:opd:confirmed-source:batch-b629de5e638c7fd2a68a03070d9fb02d120ceea1",
            locator: "print:" + printId.slice(3),
          }),
        ]),
      },
    });
    expect(subject.gameplayId).toBe(gameplayId);
    expect(witness.facts.release).toBeUndefined();
    const policy = input.eligibility.policies.find((p) => p.id === "dojo-source-era-cs6ac-cs6bc")!;
    expect(policy.practiceReprints).toContainEqual(
      expect.objectContaining({
        print: { key: subject.facts.key, revision: subject.facts.revision },
        witness: { key: witness.facts.key, revision: witness.facts.revision },
        catalogWitness: {
          subjectSaleOn: subject.facts.practiceProduct!.saleOn,
          witnessSaleOn: "2024-06-18",
          definitionId,
        },
      }),
    );
    expect(standard.playablePrintIds).not.toContain(printId);
    expect(standard.playablePrintIds).toContain(subjectId);
    expect(
      body.formats
        .filter((f) => f.playablePrintIds.includes(printId))
        .map((f) => f.id)
        .sort(),
    ).toEqual(["era-cs6ac-cs6bc", "era-csv3c", "era-csve1c2"]);
    const format = input.formats.find((f) => f.id === "era-cs6ac-cs6bc")!;
    expect(format.membership).toMatchObject({
      kind: "source-policy",
      policyId: policy.id,
      revision: policy.revision,
      mode: "practice",
      asOf: "2024-09-20",
    });
    const compiled = deriveMembership(
      { ...input, formats: [format] },
      { printIds: new Set([printId, subjectId]) },
    );
    expect(compiled.report.formats[0]!.decisions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          printId,
          physicalEligibility: expect.objectContaining({
            verdict: "unknown",
            reason: "release_unconfirmed",
          }),
          selectedForBuild: true,
        }),
        expect.objectContaining({
          printId: subjectId,
          selectedForBuild: true,
          admission: expect.objectContaining({ reason: "reviewed_catalog_practice_reprint" }),
        }),
      ]),
    );
  },
);

test("high-frequency prints previously missed by max-print or format sync are playable in Standard", () => {
  const playable = new Set(standard.playablePrintIds);
  for (const id of [
    "cn:18648", // 拉帝亚斯ex CSV9C 078/208
    "cn:18817", // 拉帝亚斯ex CSV9C 247/208
    "cn:17536", // 多龙巴鲁托ex CSV8C 159/207
    "cn:17512", // 吉雉鸡ex CSV8C 135/207
    "cn:11939", // 高级球 CSV1C 112/127
    "cn:11948", // 博士的研究 CSV1C 121/127
    "cn:13117", // 电气发生器 CSVE1C2 108/177
    "cn:21498", // 皮卡丘 PROMO21 001/M-P (J)
    "cn:21834", // 伤药 30thDC 028/040 (J)
    "cn:15683", // 轰鸣月ex CSV6C 096/128
    "cn:17444", // 厄诡椪 水井面具ex CSV8C 067/207
    "cn:19207", // 厄诡椪 水井面具ex CSVNC 017/040
    "cn:19994", // 可达鸭（湿气）CSV10C 043/222
    "cn:22447", // 可达鸭（湿气）PROMOGIFT06 479/SV-P
    "cn:19995", // 哥达鸭（湿气）CSV10C 044/222
    "cn:23138", // 小霞的可达鸭（湿气）CBB7C 03 01/07
    "cn:18381", // 三合一磁怪（过量放电）CBB5C 03 01/07
    "cn:21877", // 三合一磁怪（过量放电）PROMOSVEVENT05 388/SV-P
    "cn:13168", // 佛烈托斯ex CSV3C 005/130
    "cn:15656", // 沙基拉斯 CSV6C 069/128
    "cn:11418", // 哥达鸭 151C 055/151
    "cn:12786", // 逆转能量 CSV2C 128/128
    "cn:11938", // 朋友手册 CSV1C 111/127
    "cn:20142", // 能量再利用 CSV10C 191/222
    "cn:20898", // 超级球 CSVH5C 038/058
    "cn:22451", // 道具拆除器 PROMOGIFT06 483/SV-P
    "cn:16950", // 讲究腰带 CSVM1aC 020/033
  ]) {
    expect(playable.has(id), `Expected print ${id} in Standard`).toBe(true);
  }
});
