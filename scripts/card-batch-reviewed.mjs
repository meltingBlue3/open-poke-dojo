import { projection } from "./card-batch-io.mjs";

// Printed footer and embedded ability review (M7.9). A changed seven-column source record reopens review.
// Never infer a value from a missing field on an unlisted print.
const reviewed = Object.freeze({
  22870: "d83027013094e40af6f2d0c661b836835ce7be6b5d083759759215e5f77491ab", // 古老的羽毛化石
  23038: "a26156cb098242f29530feb435b56c6f3108c0df7ff10420d76ad3aab428c721", // 古老的羽毛化石
  23118: "94c2d83a6cf8425486eb6655fdd6d7bc5fcbdcb1c2b55bc8842d0290ddb4dbce", // 古老的羽毛化石
  18754: "1278088450ad0773dd2e94b394aa9bba5c1c3d27e91be220e9763d31f9baa82c", // 古老的根状化石
  18755: "a8e0021006764ef9d63da2e9656a4d40f73950af33c982597bf841f851c7ae78", // 古老的背盖化石
  18995: "aea7f33a43e3a9eadd390e6978089197e97e78b34ca70549a99fd728414ab66f", // 古老的根状化石
  18996: "28627ecc6b2e130c8fa1f5ae5bd54da4b4b96a96b2ce91d6bdf6f531a1575e24", // 古老的背盖化石
  19172: "54ad196c9cc71e69e089f760fe81ad8c8eec2702974c54ec9d3ad6f3c39b119a", // 古老的根状化石
  19173: "5440bb4f81657aec8da4162dbd43ca1ca8f5674fadda150b6b9c716c62b001fb", // 古老的背盖化石
  22535: "bdeda04497136c1a59c555eb5f0e8a08215edfd6341fd2af3a0af4ba2900dc3d", // 古老的背盖化石
  22703: "502480312dd6cd0c7ccad1b4b5c5339454db9d42b4e24e8d1571f72bc047a51b", // 古老的背盖化石
  22783: "da25c47ca168ea1c1cf8fb2bde741be3c3129447bf86d772345980246871de48", // 古老的背盖化石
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
// These prints store the ability in ruleText, sometimes twice. Its printed name
// is verified even on variants that lack the [特性] marker in the raw source.
function splitPrintedAbility(detail) {
  const [body, featureDesc, ...tail] = detail.ruleText.split("|");
  const featureName = { Y1525: "原始之根", Y1526: "背盖守护", Y1686: "羽毛守护" }[detail.yorenCode];
  if (!featureName) return { detail, conflict: true };
  const usage = tail.pop();
  if (
    tail.length &&
    (tail.length !== 2 || tail[0] !== "[特性] " + featureName || tail[1] !== featureDesc)
  )
    return { detail, conflict: true };
  return {
    review: "embedded-ability",
    detail: {
      ...detail,
      ruleText: body + "|" + usage,
      featureFlag: "1",
      cardFeatureItemList: [{ featureName, featureDesc }],
    },
  };
}
export function reviewedDetail(raw, detail) {
  const digest = reviewed[raw.id];
  if (!digest) return { detail };
  if (projection([raw]) !== digest) return { detail, conflict: true };
  if (raw.card_type === "2") return splitPrintedAbility(detail);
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
