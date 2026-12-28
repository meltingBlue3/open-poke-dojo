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
    15683, // 轰鸣月ex CSV6C 096/128
    17444, // 厄诡椪 水井面具ex CSV8C 067/207
    19207, // 厄诡椪 水井面具ex CSVNC 017/040
    19994, // 可达鸭（湿气）CSV10C 043/222
    22447, // 可达鸭（湿气）PROMOGIFT06 479/SV-P
    19995, // 哥达鸭（湿气）CSV10C 044/222
    23138, // 小霞的可达鸭（湿气）CBB7C 03 01/07
    18381, // 三合一磁怪（过量放电）CBB5C 03 01/07
    21877, // 三合一磁怪（过量放电）PROMOSVEVENT05 388/SV-P
    13168, // 佛烈托斯ex CSV3C 005/130
    15656, // 沙基拉斯 CSV6C 069/128
    11418, // 哥达鸭 151C 055/151
    12786, // 逆转能量 CSV2C 128/128
    11938, // 朋友手册 CSV1C 111/127
    20142, // 能量再利用 CSV10C 191/222
    20898, // 超级球 CSVH5C 038/058
    22451, // 道具拆除器 PROMOGIFT06 483/SV-P
    16950, // 讲究腰带 CSVM1aC 020/033
  ]) {
    expect(playable.has(id), `Expected print ${id} in Standard`).toBe(true);
  }
});
