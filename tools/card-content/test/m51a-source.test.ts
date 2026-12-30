import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import {
  cleanSinglePrint,
  freezeSourceSnapshot,
  sha256Hex,
  type FrozenSourceSnapshot,
  type RawCardRow,
} from "@open-poke-dojo/card-import";
import { authoringInput } from "../src/authoring.js";
import { authoringSchema } from "../src/membership-schema.js";
import { buildPackage, readPackage } from "@open-poke-dojo/cards";
import { deriveMembership } from "../src/membership.js";
import { sha256 } from "../src/hash.js";
import { checkPrintedPokemon, checkPrintedNonPokemon } from "./m51a-source-slots.js";

// Pin a validation-only subset of the user's local source, not a formal importer receipt.
// Columns: print ID, name, yoren, collector number, mark, category, feature flag, slot kinds.
const inventory = [
  [13079, "小嘴蜗", "P616", "008/177", "E", "pokemon", "2", ["D"]],
  [13080, "敏捷虫", "P617", "009/177", "E", "pokemon", "2", ["E"]],
  [13081, "火狐狸", "P653", "020/177", "F", "pokemon", "2", ["E", "D"]],
  [13082, "长尾火狐", "P654", "021/177", "F", "pokemon", "2", ["D", "E"]],
  [13083, "妖火红狐", "P655", "022/177", "F", "pokemon", "2", ["E", "E"]],
  [13084, "花舞鸟", "P741", "023/177", "E", "pokemon", "1", ["E", "F"]],
  [13085, "冰砌鹅", "P875", "040/177", "E", "pokemon", "2", ["E", "D"]],
  [13086, "雷丘V", "Y1001", "041/177", "F", "pokemon", "2", ["E", "E"]],
  [13087, "闪电鸟", "P145", "044/177", "F", "pokemon", "1", ["D", "F"]],
  [13088, "咩利羊", "P179", "045/177", "E", "pokemon", "2", ["E", "D"]],
  [13089, "茸茸羊", "P180", "046/177", "E", "pokemon", "1", ["D", "F"]],
  [13090, "帕奇利兹", "P417", "049/177", "G", "pokemon", "1", ["E", "F"]],
  [13091, "捷拉奥拉", "P807", "050/177", "F", "pokemon", "2", ["E", "D"]],
  [13092, "雷吉艾勒奇", "P894", "051/177", "E", "pokemon", "2", ["D", "E"]],
  [13093, "美洛耶塔", "P648", "059/177", "E", "pokemon", "2", ["E"]],
  [13094, "妙喵", "P677", "060/177", "F", "pokemon", "2", ["D", "D"]],
  [13095, "超能妙喵", "P678", "061/177", "F", "pokemon", "1", ["D", "F"]],
  [13096, "花舞鸟", "P741", "064/177", "E", "pokemon", "2", ["E", "D"]],
  [13097, "多龙梅西亚", "P885", "065/177", "E", "pokemon", "2", ["E"]],
  [13098, "多龙奇", "P886", "066/177", "E", "pokemon", "2", ["D", "E"]],
  [13099, "多龙巴鲁托", "P887", "067/177", "E", "pokemon", "2", ["E", "D"]],
  [13100, "怪力V", "Y941", "068/177", "F", "pokemon", "2", ["E", "D"]],
  [13101, "怪力VMAX", "Y978", "069/177", "F", "pokemon", "2", ["E", "E"]],
  [13102, "伽勒尔 闪电鸟", "Y846", "070/177", "E", "pokemon", "1", ["E", "F"]],
  [13103, "利欧路", "P447", "073/177", "F", "pokemon", "2", ["D"]],
  [13104, "路卡利欧", "P448", "074/177", "F", "pokemon", "1", ["E", "F"]],
  [13105, "列阵兵", "P870", "076/177", "F", "pokemon", "2", ["E", "D"]],
  [13106, "阿柏蛇", "P023", "078/177", "G", "pokemon", "2", ["E"]],
  [13107, "阿柏怪ex", "Y1183", "079/177", "G", "pokemon", "2", ["E", "E"]],
  [13108, "伽勒尔 火焰鸟", "Y820", "080/177", "E", "pokemon", "1", ["E", "F"]],
  [13109, "阿勃梭鲁", "P359", "084/177", "F", "pokemon", "2", ["E", "E"]],
  [13110, "莫鲁贝可", "P877", "085/177", "E", "pokemon", "2", ["E", "E"]],
  [13111, "七夕青鸟", "P334", "089/177", "E", "pokemon", "1", ["D", "F"]],
  [13112, "青绵鸟", "P333", "094/177", "F", "pokemon", "2", ["E"]],
  [13113, "老翁龙", "P780", "099/177", "E", "pokemon", "2", ["E", "E"]],
  [13114, "贪心栗鼠", "P819", "100/177", "G", "pokemon", "1", ["D", "F"]],
  [13115, "能量签", "Y145", "103/177", "F", "trainer", null, ["T"]],
  [13116, "能量再利用", "Y146", "107/177", "E", "trainer", null, ["T"]],
  [13117, "电气发生器", "Y1206", "108/177", "G", "trainer", null, ["T"]],
  [13118, "坚毅铁镐", "Y953", "110/177", "F", "trainer", null, ["T"]],
  [13119, "朋友手册", "Y87", "115/177", "G", "trainer", null, ["T"]],
  [13120, "健行鞋", "Y1150", "116/177", "F", "trainer", null, ["T"]],
  [13121, "强力糖锭", "Y859", "119/177", "E", "trainer", null, ["T"]],
  [13122, "灵界面具", "Y906", "136/177", "E", "trainer", null, ["T"]],
  [13123, "花月", "Y864", "139/177", "E", "trainer", null, ["T"]],
  [13124, "小菊儿的璀璨", "Y865", "140/177", "E", "trainer", null, ["T"]],
  [13125, "查克洛", "Y1081", "146/177", "F", "trainer", null, ["T"]],
  [13126, "莎莉娜", "Y1136", "152/177", "F", "trainer", null, ["T"]],
  [13127, "伯特与天桐与寇恩", "Y870", "164/177", "E", "trainer", null, ["T"]],
  [13128, "风暴山脉", "Y871", "166/177", "E", "trainer", null, ["T"]],
  [13129, "汇流能量", "Y873", "175/177", "E", "energy", null, ["N"]],
] as const;
// Canonical owners in the same print order as the frozen, independently hashed Bronze inventory.
const canonicalOwners = [
  "GC-001033",
  "GC-001035",
  "GC-001090",
  "GC-001091",
  "GC-001092",
  "GC-001178",
  "GC-001319",
  "GC-001336",
  "GC-000535",
  "GC-000568",
  "GC-000571",
  "GC-000797",
  "GC-001236",
  "GC-001334",
  "GC-001088",
  "GC-001126",
  "GC-001128",
  "GC-001179",
  "GC-001328",
  "GC-001330",
  "GC-001331",
  "GC-001878",
  "GC-001883",
  "GC-001855",
  "GC-000823",
  "GC-000828",
  "GC-001314",
  "GC-000058",
  "GC-001368",
  "GC-001853",
  "GC-000759",
  "GC-001320",
  "GC-000737",
  "GC-000733",
  "GC-001223",
  "GC-001250",
  "GC-001554",
  "GC-001561",
  "GC-001385",
  "GC-001880",
  "GC-001861",
  "GC-001358",
  "GC-001858",
  "GC-001872",
  "GC-001859",
  "GC-001860",
  "GC-001342",
  "GC-001355",
  "GC-001862",
  "GC-001863",
  "GC-001864",
];
const reusedDefinitions = [
  [13084, "GC-001178.v1"],
  [13085, "GC-001319.v1"],
  [13093, "GC-001088.v1"],
  [13108, "GC-001853.v1"],
  [13116, "GC-001561.v1"],
  [13119, "GC-001861.v1"],
  [13121, "GC-001858.v1"],
  [13124, "GC-001860.v1"],
  [13129, "GC-001864.v1"],
] as const;
const digests = {
  printIdsSha256: "81be0f70755f4711dc412d7ace5f98efb840dc23f6e1c9f1826821f0b22132cd",
  projection09Sha256: "fc8d72717bf50ba33c097609879183d9d2f4ea9933be2664c34bc4b04716a875",
  sevenColumnSha256: "51bc8371aaace3cc1210aa9016fdca1890a5e9d6dcec3e7e43fee4bbdf5581ad",
};
const evidenceDigest = "02a6b9ace248a1695b40ae66eb1fee179c6ad13c9e3d41eb7659cf14aaf105a9";
const cleaningDigest = "6f765ab3f8a27c18a6737804d235a5ca11623ecacd136f1c0cd27e1386ddec62";
const digest = (value: unknown) => sha256Hex(JSON.stringify(value));

test("M5.1a offline inventory pins all 51 CSVE1C2 identities and 80 cleaned slots", () => {
  expect(digest(inventory)).toBe(evidenceDigest);
  expect(digest(inventory.map(([id]) => id))).toBe(digests.printIdsSha256);
  expect(inventory).toHaveLength(51);
  expect(new Set(inventory.map((r) => r[3])).size).toBe(51);
  expect(inventory.filter((r) => r[5] === "pokemon")).toHaveLength(36);
  expect(inventory.filter((r) => r[5] === "trainer")).toHaveLength(14);
  expect(inventory.filter((r) => r[5] === "energy")).toHaveLength(1);
  const slots = inventory.flatMap((r) => [...r[7]]);
  expect(slots).toHaveLength(80);
  expect(slots.filter((kind) => kind === "D")).toHaveLength(20);
  expect(slots.filter((kind) => kind === "F")).toHaveLength(10);
});

test("authored CSVE1C2 faces match the pinned source identities and nine reused revisions", () => {
  const authored = authoringSchema.parse(
    authoringInput(fileURLToPath(new URL("../../../content/source", import.meta.url))),
  );
  const faces = authored.prints.filter((p) => p.setCode === "CSVE1C2");
  for (const face of faces) {
    const evidence = inventory.find(([id]) => "cn:" + id === face.printId);
    expect(evidence, String(face.printId)).toBeDefined();
    const [, name, , number, , category] = evidence!;
    expect(face.collectorNumber).toBe(number);
    expect(face.gameplayId).toBe(canonicalOwners[inventory.indexOf(evidence!)]);
    expect(
      authored.revisions.some(
        ({ definition }) =>
          definition.gameplayId === face.gameplayId &&
          definition.name === name &&
          definition.category === category,
      ),
    ).toBe(true);
  }
  for (const [id, revision] of reusedDefinitions) {
    const face = faces.find((f) => f.printId === "cn:" + id);
    expect(face, String(id)).toBeDefined();
    expect(authored.reviewedDefinitions).toContain(revision);
    expect(
      authored.revisions.some(
        ({ definition }) =>
          definition.gameplayId === face!.gameplayId && definition.definitionId === revision,
      ),
    ).toBe(true);
  }
});

const sourcePath = process.env["OPD_M51A_SOURCE_SQLITE"]?.trim();

function readSubset(sql: string, product: string): FrozenSourceSnapshot {
  if (!sourcePath) throw Error("OPD_M51A_SOURCE_SQLITE is required for this live-source probe");
  const db = new DatabaseSync(sourcePath, { readOnly: true });
  try {
    db.exec("PRAGMA query_only = ON");
    const rows = db.prepare(sql).all(product) as unknown as RawCardRow[];
    return freezeSourceSnapshot(rows, {
      sourceSystem: "wishlab-sqlite",
      dataset: "cards",
      region: "CN",
      language: "zh-CN",
      scopeKind: "subset_draft",
      expectedCommodities: [product],
      completeCredential: true,
      effectiveAt: "2026-12-25T00:00:00Z",
    });
  } finally {
    db.close();
  }
}

test.skipIf(!sourcePath)(
  "live SQLite exactly reproduces the full CSVE1C2 sample and cleaned slots",
  () => {
    const snapshot = readSubset(
      "SELECT * FROM cards WHERE commodity_code=? ORDER BY id ASC",
      "CSVE1C2",
    );
    expect(snapshot.digests).toEqual(digests);
    expect(snapshot.batchBlockingErrors).toEqual([]);
    expect(snapshot.records).toHaveLength(51);
    const cleaned = snapshot.records.map(cleanSinglePrint);
    const actual = snapshot.records.map((record, i) => [
      record.printId,
      record.row.name,
      record.row.yoren_code,
      record.parsedDetail?.["collectionNumber"],
      record.parsedDetail?.["regulationMarkText"],
      cleaned[i]!.baseFacts.printedCategory,
      record.parsedDetail?.["featureFlag"] ?? null,
      cleaned[i]!.rawSlots.map((slot) => slot.kind),
    ]);
    expect(actual).toEqual(inventory);
    expect(snapshot.records.flatMap((r) => r.crossLocationIssues)).toEqual([]);
    expect(cleaned.flatMap((r) => r.findings)).toEqual([]);
    const slots = cleaned.flatMap((r) => r.rawSlots);
    expect(slots.filter((s) => s.rawText === "none")).toHaveLength(20);
    expect(slots.filter((s) => s.rawText === "none").every((s) => s.kind === "D")).toBe(true);
    for (const row of snapshot.records.filter((r) => r.parsedDetail?.["featureFlag"] === "1")) {
      expect(
        cleaned.find((r) => r.printId === row.printId)!.rawSlots.some((s) => s.kind === "F"),
      ).toBe(true);
    }
    // The digest covers every cleaned base fact and ordered raw slot including cost, damage,
    // raw text/sentinel and parser disposition. A structural cleaning refactor must preserve it.
    expect(digest(cleaned.map((r) => [r.printId, r.baseFacts, r.rawSlots, r.findings]))).toBe(
      cleaningDigest,
    );
  },
);

test.skipIf(!sourcePath)(
  "auxiliary CSVH1C basic energies are separately sourced and not counted among 51",
  () => {
    const snapshot = readSubset(
      "SELECT * FROM cards WHERE commodity_code=? AND id BETWEEN 12651 AND 12658 ORDER BY id ASC",
      "CSVH1C",
    );
    expect(snapshot.batchBlockingErrors).toEqual([]);
    expect(snapshot.digests.sevenColumnSha256).toBe(
      "65bc50c6e55b742d1abd5a79635bee9f7cc02516d7fcac818b3727b0dd6ff62e",
    );
    expect(snapshot.records).toHaveLength(8);
    const cleaned = snapshot.records.map(cleanSinglePrint);
    expect(cleaned.map((r) => r.baseFacts.attributeCode)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(cleaned.flatMap((r) => r.findings)).toEqual([]);
    for (const record of snapshot.records) {
      expect(record.parsedDetail?.["commodityList"]).toEqual(
        expect.arrayContaining([expect.objectContaining({ commodityCode: "CSVE1C2" })]),
      );
    }
  },
);

test.skipIf(!sourcePath)(
  "live SQLite validates every admitted CSVE1C2 print's bound card face and ordered slots",
  () => {
    const snapshot = readSubset(
      "SELECT * FROM cards WHERE commodity_code=? ORDER BY id ASC",
      "CSVE1C2",
    );
    const { body } = deriveMembership(
      authoringInput(fileURLToPath(new URL("../../../content/source", import.meta.url))),
      false,
    );
    const release = readPackage(buildPackage(body, sha256), sha256);
    const profile = release.profiles["era-csve1c2"]!;
    const faces = body.prints.filter(
      (p) => p.setCode === "CSVE1C2" && profile.content.prints[p.printId],
    );
    // Every primary print must now carry a catalog binding independently of the two rosters.
    expect(faces).toHaveLength(51);
    for (const face of faces) {
      const source = snapshot.recordById.get(Number(face.printId.slice(3)))!;
      expect(source, String(face.printId)).toBeDefined();
      const definition = profile.content.definitions[face.gameplayId]!;
      expect(definition, String(face.printId)).toBeDefined();
      const cleaned = cleanSinglePrint(source);
      expect(definition.name).toBe(cleaned.rawName);
      expect(definition.category).toBe(cleaned.baseFacts.printedCategory);
      expect(face.collectorNumber).toBe(source.parsedDetail?.["collectionNumber"]);
      if (definition.category === "pokemon") checkPrintedPokemon(face, definition, source, cleaned);
      else checkPrintedNonPokemon(face, definition, cleaned);
    }
  },
);
