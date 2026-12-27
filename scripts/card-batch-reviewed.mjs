import { projection } from "./card-batch-io.mjs";

// Printed footer review (M7.9). A changed seven-column source record reopens review.
// Never infer a value from a missing field on an unlisted print.
const reviewed = Object.freeze({
  13927: "42959d23b37df0d6507a0813c97af863819adb103faf5b7ac8bcd48a8374a78b", // 皮卡丘
  18964: "8a1f9531ca6b553190588da08b07b64177e1d492951591e93f1be02515560895", // 帝牙卢卡
  18965: "436ee343a48f6b75431620c910f690a0670d1fd83615ff9b34e39a0de5a7d686", // 帕路奇亚
  18966: "bb434453fa0d71ce9657e45d3c056b9e9c70a736c057f334672718389fb0c5a0", // 酋雷姆
  18967: "bae64d8fb3922ac24334f164ef22b354ab5f736c9cb610be88f6ea6f35507192", // 啃果虫
  18968: "b2508efd0caffd2325534a668595e3f669bcdb07310733d7ccae5b4d41aa2b80", // 苹裹龙
  18969: "be20ff9cef46d015a7d2c068cea9b0d0fd1550852507068be56b4ac2007de41b", // 丰蜜龙
  18970: "b39aff8a133706c2508b437eb2ef88dd9c62a4f435ae2f5d71f0705f430a31c2", // 无极汰那
  19141: "d28c242738525e266e3dd3e853b502d48b8c77e28fd1de9bdb5a9046055f66cb", // 帝牙卢卡
  19142: "833c6b483fb5dce2e46919d7b229099ea83da8d43a3eda719f1ace9717b5e905", // 帕路奇亚
  19143: "89bbfea34abff9f8900fd7cdcbd53b09fefc7b85769a1e6d3d61a4dddf4a94b1", // 酋雷姆
  19144: "f8cb09c0ca710495f6277827e34201e476950dfafa4bbb6dd09862d5cd1f5c81", // 啃果虫
  19145: "39521017b08b8a65d5db137b7fea5469a793b77785661d9e01979a9ea029b67f", // 苹裹龙
  19146: "b4debba3cdba3d43d3f44b2fe411992fe0642d778b6ee065bde558882474bf60", // 丰蜜龙
  19147: "92fd0d4df4cfc577ad76183bb8ce6e95b87a67cdb89be3781e0474269b75df40", // 无极汰那
  19220: "c5fdb1ae9896ebab65c21b481ccf95061c06f1315ac80a917edef3075acc2eec", // 裹蜜虫
  22858: "9bd210a61a8931ea05947ffe5379b408808d87e9ca2811c45666f2a5a351b0db", // 赤面龙
});
export function reviewedDetail(raw, detail) {
  const digest = reviewed[raw.id];
  if (!digest) return { detail };
  if (projection([raw]) !== digest) return { detail, conflict: true };
  if (raw.id === 13927 && detail.retreatCost === undefined)
    return { detail: { ...detail, retreatCost: 1 }, review: "retreat-1" };
  if (
    detail.attribute === "10" &&
    detail.weaknessType === "10" &&
    detail.weaknessFormula === undefined
  ) {
    const copy = { ...detail };
    delete copy.weaknessType;
    return { detail: copy, review: "blank-weakness" };
  }
  return { detail, conflict: true };
}
