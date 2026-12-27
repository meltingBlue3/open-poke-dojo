import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";

const root = new URL("../../../", import.meta.url);
const { body } = deriveMembership(
  authoringInput(fileURLToPath(new URL("content/source", root))),
  false,
);
const standard = body.formats.find((f) => f.id === "standard")!;

test("every print registered for a Standard-bound gameplay card is playable in Standard", () => {
  const playable = new Set(standard.playablePrintIds);
  const bound = new Set(standard.effectiveDefinitions.map((b) => b.gameplayId));
  const missing = body.prints
    .filter((p) => bound.has(p.gameplayId) && !playable.has(p.printId))
    .map((p) => `${p.gameplayId}:${p.printId}(${p.setCode ?? "?"} ${p.collectorNumber ?? "?"})`);
  expect(missing).toEqual([]);
});

test("high-frequency prints previously missed by max-print or format sync are playable in Standard", () => {
  const playable = new Set(standard.playablePrintIds);
  for (const id of [
    18648, // 拉帝亚斯ex CSV9C 078/208
    18817, // 拉帝亚斯ex CSV9C 247/208
    17536, // 多龙巴鲁托ex CSV8C 159/207
    17512, // 吉雉鸡ex CSV8C 135/207
    11939, // 高级球 CSV1C 112/127
    11948, // 博士的研究 CSV1C 121/127
    13117, // 电气发生器 CSVE1C2 108/177
    21498, // 皮卡丘 PROMO21 001/M-P (J)
    21834, // 伤药 30thDC 028/040 (J)
  ]) {
    expect(playable.has(id), `Expected print ${id} in Standard`).toBe(true);
  }
});
