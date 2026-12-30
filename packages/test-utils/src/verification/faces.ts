import { lookup } from "@open-poke-dojo/engine";
import { presentationCatalog, standardPlayableContent } from "./catalog.js";
import { cardFace } from "@open-poke-dojo/cards";
// Local verification prints only. These asset aliases never enter decks or match state.
// A representative illustration does not imply rule admission for that print.
const localArt: Readonly<Record<string, string | null>> = {
  "cn:9001": "cn:22787", // 博士的研究
  "cn:9002": "cn:23324", // 宝可梦交替
  "cn:9003": "cn:5970", // 古兹马
  "cn:30003": null,
  "cn:30004": null,
  "cn:30016": null,
  "cn:30018": null, // Synthetic fixtures
  "cn:30006": "cn:210",
  "cn:30007": "cn:211", // 多边兽、多边兽2型
  "cn:30008": "cn:16918", // 神奇糖果
  "cn:30009": "cn:10204", // 洗翠 黏美龙V
  "cn:30021": "cn:4158", // 大护符
  "cn:31029": "cn:16903", // 奇鲁莉安
  "cn:31031": "cn:13761", // 老大的指令
  "cn:32001": "cn:16931",
  "cn:32002": "cn:16007",
  "cn:32003": "cn:16936", // 小火龙、火恐龙、喷火龙ex
  "cn:32004": "cn:16902", // 拉鲁拉丝
  "cn:32007": "cn:20715", // 巢穴球
};

const showcaseOrder = [
  "cn:32003",
  "cn:32001",
  "cn:32002",
  "cn:12713",
  "cn:32004",
  "cn:31029",
  "cn:16257",
  "cn:16275",
  "cn:30009",
  "cn:10234",
];

export function verificationFaces() {
  return Object.fromEntries(
    Object.values(presentationCatalog).map((face) => {
      const id = face.printId;
      return [
        id,
        {
          ...cardFace(lookup(standardPlayableContent, id), face, face.formats),
          ...face,
          ...(id in localArt ? { artPrintId: localArt[id]! } : {}),
          ...(showcaseOrder.includes(id) ? { showcaseOrder: showcaseOrder.indexOf(id) } : {}),
        },
      ];
    }),
  );
}
