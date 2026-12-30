import { toCnSourceRow } from "../../cards/src/print-id.js";
import {
  assertFrozenSourceEvidence,
  frozenSource as sqlite,
} from "./helpers/frozen-source-evidence.js";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, test } from "vitest";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";

const candidates = [
  {
    representative: "cn:11946",
    unique: ["cn:11946", "cn:11973", "cn:11986", "cn:12478", "cn:15573", "cn:18182"],
    mirrors: ["cn:12099", "cn:12212"],
    sha: "b338739821f123df4106eb7e6e4929dab0fdbc7e8a60a22206f9ff7b48e00236",
    allSha: "e6da22055d8f55f135705cc154172f472aacac61d37fcb130457df545229f08f",
  },
  {
    representative: "cn:14784",
    unique: ["cn:14784", "cn:14809", "cn:14817", "cn:15137", "cn:19537", "cn:19556", "cn:20944"],
    mirrors: ["cn:14934", "cn:15049", "cn:15227", "cn:19761", "cn:19932", "cn:21025"],
    sha: "c9b514a141346adb1bb1826b72252c9bb579f7bc9b6ee885abc39f2ded732de2",
    allSha: "73a0d1325ff08b83acdb63056c43ce56edf96d0375ed15f74e707710c9cd0d4c",
  },
  {
    representative: "cn:16342",
    unique: ["cn:16342"],
    mirrors: [],
    sha: "fb34c29adaf63b6964418df2d2cae4de531f41184138c1a84c8a5f681a892e37",
    allSha: "fb34c29adaf63b6964418df2d2cae4de531f41184138c1a84c8a5f681a892e37",
  },
  {
    representative: "cn:16347",
    unique: ["cn:16347"],
    mirrors: [],
    sha: "baa5e32a25b2865152007fd931626e2e6d4c8c97459e9fc2b0f42138c4f7d977",
    allSha: "baa5e32a25b2865152007fd931626e2e6d4c8c97459e9fc2b0f42138c4f7d977",
  },
  {
    representative: "cn:16349",
    unique: ["cn:16349"],
    mirrors: [],
    sha: "da9ca0593944061053a4adc865cfab8a81a62254472d68ffc0b90a0910d13847",
    allSha: "da9ca0593944061053a4adc865cfab8a81a62254472d68ffc0b90a0910d13847",
  },
  {
    representative: "cn:16353",
    unique: ["cn:16353"],
    mirrors: [],
    sha: "bbb7a693d043873260fabe02b6f96c6c4249e81f787274f19ac3942cde5d5459",
    allSha: "bbb7a693d043873260fabe02b6f96c6c4249e81f787274f19ac3942cde5d5459",
  },
  {
    representative: "cn:16355",
    unique: ["cn:16355", "cn:19516"],
    mirrors: [],
    sha: "37ce81f615a2d856d52615bc327e13e98aa6a2914aee9cca3d1716331506c9eb",
    allSha: "37ce81f615a2d856d52615bc327e13e98aa6a2914aee9cca3d1716331506c9eb",
  },
  {
    representative: "cn:17542",
    unique: ["cn:17542", "cn:17607", "cn:20743"],
    mirrors: [],
    sha: "dd0c3a3177f8ed7992a10adf047d289681ad9c7b1cfec98aa31e1478c8772d1d",
    allSha: "dd0c3a3177f8ed7992a10adf047d289681ad9c7b1cfec98aa31e1478c8772d1d",
  },
  {
    representative: "cn:17555",
    unique: ["cn:17555"],
    mirrors: [],
    sha: "7dd294e299f7cbfbaf31de1fa31bf84b4323b306f455b51f4a35125528504033",
    allSha: "7dd294e299f7cbfbaf31de1fa31bf84b4323b306f455b51f4a35125528504033",
  },
  {
    representative: "cn:18599",
    unique: ["cn:18599", "cn:18788", "cn:18828"],
    mirrors: [],
    sha: "8dc21aa5732d72b5f9ae9df7395c8d76e7c722c14754e430adfbc7d2fcbadc2f",
    allSha: "8dc21aa5732d72b5f9ae9df7395c8d76e7c722c14754e430adfbc7d2fcbadc2f",
  },
  {
    representative: "cn:18634",
    unique: ["cn:18634", "cn:18792", "cn:18816"],
    mirrors: [],
    sha: "10f9048145296fb266a2b9d7699287275cf641c59e87cf40f9da4a40d2ecdd75",
    allSha: "10f9048145296fb266a2b9d7699287275cf641c59e87cf40f9da4a40d2ecdd75",
  },
  {
    representative: "cn:18689",
    unique: ["cn:18689", "cn:18796", "cn:18818"],
    mirrors: [],
    sha: "0d6aed65285c5c175ca11abd4a3087c7be1c07d3788589e50fc7a9cfb3207caf",
    allSha: "0d6aed65285c5c175ca11abd4a3087c7be1c07d3788589e50fc7a9cfb3207caf",
  },
  {
    representative: "cn:18708",
    unique: ["cn:18708", "cn:18797", "cn:18819"],
    mirrors: [],
    sha: "86825f194d096621bd3b0a9cc75d7a1f73ee6531af94a40a36adc84b752cd0c7",
    allSha: "86825f194d096621bd3b0a9cc75d7a1f73ee6531af94a40a36adc84b752cd0c7",
  },
  {
    representative: "cn:18746",
    unique: ["cn:18746"],
    mirrors: [],
    sha: "208265f620a26b1c55df75d2acdab3a17ba0a86a8cef5978a6cee95df4bc78a4",
    allSha: "208265f620a26b1c55df75d2acdab3a17ba0a86a8cef5978a6cee95df4bc78a4",
  },
  {
    representative: "cn:18750",
    unique: ["cn:18750"],
    mirrors: [],
    sha: "d9d0da2611839fea010f714a417f68492f396330d83a497de95f7a7baf900bbe",
    allSha: "d9d0da2611839fea010f714a417f68492f396330d83a497de95f7a7baf900bbe",
  },
  {
    representative: "cn:18752",
    unique: ["cn:18752"],
    mirrors: ["cn:18994", "cn:19171"],
    sha: "f8f7e76899aebc8ccbdd0db277ddde133899dba03daf73eab4232978f961d9a8",
    allSha: "d6a3826d1d2b3999553d67079327ae1ebe884e7f60fb6a91a69aaa585e93170e",
  },
  {
    representative: "cn:18753",
    unique: ["cn:18753"],
    mirrors: [],
    sha: "65ce0a9752c69a74cdf9533141af2ad37f74a43e1e226cfa24253b57c93e82c9",
    allSha: "65ce0a9752c69a74cdf9533141af2ad37f74a43e1e226cfa24253b57c93e82c9",
  },
  {
    representative: "cn:18756",
    unique: ["cn:18756"],
    mirrors: [],
    sha: "41719f057006cd146e88fdcab431d8cb931c5d81381bbdaadf31b7dae2295ca8",
    allSha: "41719f057006cd146e88fdcab431d8cb931c5d81381bbdaadf31b7dae2295ca8",
  },
  {
    representative: "cn:18758",
    unique: ["cn:18758"],
    mirrors: [],
    sha: "3d23aba32cc4fb0234e6b3c3118acfae8af7d829238c3462583b8be3bfcf9ec4",
    allSha: "3d23aba32cc4fb0234e6b3c3118acfae8af7d829238c3462583b8be3bfcf9ec4",
  },
  {
    representative: "cn:19500",
    unique: ["cn:19500"],
    mirrors: [],
    sha: "6d228448d567c7636227f7bc3a4427235bc34be293ce405826be337cbd080842",
    allSha: "6d228448d567c7636227f7bc3a4427235bc34be293ce405826be337cbd080842",
  },
  {
    representative: "cn:20130",
    unique: ["cn:20130", "cn:20201", "cn:20769"],
    mirrors: [],
    sha: "1e9ca13beb56f192398fdf19a10109466270a3d9b51a0f58a9e2f6fe1fb86909",
    allSha: "1e9ca13beb56f192398fdf19a10109466270a3d9b51a0f58a9e2f6fe1fb86909",
  },
  {
    representative: "cn:20166",
    unique: ["cn:20166"],
    mirrors: ["cn:20429", "cn:20627"],
    sha: "0a67152853eaff0f88ea4175d591475ea4585557cee29fd3c6b84572c64c8180",
    allSha: "0440922632f69a800f07e65384a3195b2c6fca66728ec6bc2af6bdfa88b7566e",
  },
];
const admitted = candidates.filter(
  (candidate) => !["cn:11946", "cn:18708"].includes(candidate.representative),
);
const predecessors = [
  "cn:18706",
  "cn:18687",
  "cn:18688",
  "cn:14701",
  "cn:12758",
  "cn:18597",
  "cn:18598",
  "cn:20129",
];
const sha = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const sourceRoot = fileURLToPath(new URL("../../../content/source/", import.meta.url));

test("admitted candidates use one Standard gameplay identity, exact reprints and no catalog mirrors", () => {
  const { body } = deriveMembership(authoringInput(sourceRoot), {});
  const standard = body.formats.find((format) => format.id === "standard")!;
  const enabled = new Set(standard.playablePrintIds);
  const prints = new Map(body.prints.map((print) => [print.printId, print.gameplayId]));
  for (const candidate of admitted) {
    const gid = prints.get(candidate.representative);
    expect(gid, String(candidate.representative)).toBeDefined();
    expect(enabled.has(candidate.representative)).toBe(true);
    for (const id of candidate.unique) {
      expect(prints.get(id), String(id)).toBe(gid);
      expect(enabled.has(id), String(id)).toBe(true);
    }
    for (const id of candidate.mirrors) expect(prints.get(id), String(id)).not.toBe(gid);
  }
  expect(new Set(admitted.map((c) => prints.get(c.representative))).size).toBe(20);
  for (const id of predecessors) expect(enabled.has(id), String(id)).toBe(true);
  // A new Hydreigon sharing a yoren code has a different ability, attack and no Tera rule.
  if (prints.has("cn:18689")) {
    for (const id of ["cn:22851", "cn:22952", "cn:22960"])
      expect(prints.get(id)).not.toBe(prints.get("cn:18689"));
  }
});

test("historical formats and roster locks retain their canonical-ID normalized baseline entries", () => {
  const { lock } = deriveMembership(authoringInput(sourceRoot), {});
  const historical = lock.formats.filter((f) => f.id !== "standard");
  expect(historical).toHaveLength(9);
  expect(sha(historical)).toBe("4b6a9a500fdd6d376c6683d3eda20e04570b61a51d6219bd8a316fc7e17d3749");
  expect(lock.rosters).toHaveLength(33);
  expect(sha(lock.rosters[29])).toBe(
    "a66146a39eed1638297430b57e41008568e42c734f8cd4fe5e45607d08fcb812",
  );
  expect(sha(lock.rosters.slice(27).filter((r) => r.id !== "std-n-zoroark-ex"))).toBe(
    "19bc2e8edd40954efea648b60d09b6126d07d314045201bc8fa350016546a2a5",
  );
  expect(sha(lock.rosters.slice(0, 27))).toBe(
    "276cca6214a89bfcd32f81a8de9fa0a8b7ffa5016f58bb08a166cf70d2b7aa8f",
  );
});

test.skipIf(!sqlite)("frozen seven-column projection including catalog mirrors", () =>
  assertFrozenSourceEvidence([
    ...candidates,
    {
      unique: admitted.flatMap((c) => c.unique),
      mirrors: admitted.flatMap((c) => c.mirrors),
      sha: "9d22a263bcb1f799ffc90d714b2e2ca8c79e786420c60c761c3da9fc10b358fd",
      allSha: "29efaafe72fa83b2106c79d1217cb6910e2d3a704ad478dd5cad7c501eab7317",
    },
    {
      unique: candidates.flatMap((c) => c.unique),
      mirrors: candidates.flatMap((c) => c.mirrors),
      sha: "87624b4109ea9e22b69aaeb8fc51f58416bab7b67e41a5393955bbf845ceff5f",
      allSha: "9dcc8942ffd24719c954859385bc1cb426a19b49bb374c8ff0e8bb311bf894e0",
    },
  ]),
);

type SourceFace = {
  cardName: string;
  ruleText: string;
  commodityCode: string;
  collectionNumber: string;
  rarityText: string;
  specialCard?: string;
  hp?: number;
  attribute?: string;
  retreatCost?: number;
  evolveText?: string;
  weaknessType?: string;
  resistanceType?: string;
  cardFeatureItemList?: { featureName: string; featureDesc: string }[];
  abilityItemList?: {
    abilityName: string;
    abilityText: string;
    abilityCost: string;
    abilityDamage: string;
  }[];
};
type Body = ReturnType<typeof deriveMembership>["body"];
type Definition = Body["revisions"][number]["definition"];
type Print = Body["prints"][number];

function verifySlots(d: Extract<Definition, { category: "pokemon" }>, p: Print, raw: SourceFace) {
  const features = raw.cardFeatureItemList ?? [];
  const attacks = raw.abilityItemList ?? [];
  expect(d.abilities?.map((a) => a.name) ?? []).toEqual(features.map((a) => a.featureName));
  expect(d.attacks?.map((a) => a.name) ?? []).toEqual(attacks.map((a) => a.abilityName));
  for (const [i, slot] of (d.abilities ?? []).entries())
    expect(p.slotText?.[slot.id]).toBe(features[i]!.featureDesc);
  for (const [i, slot] of (d.attacks ?? []).entries()) {
    const attack = attacks[i]!;
    expect(slot.cost).toEqual(attack.abilityCost.split(",").map(Number));
    if (attack.abilityText !== "none") expect(p.slotText?.[slot.id]).toBe(attack.abilityText);
    if (/^\d+$/u.test(attack.abilityDamage)) expect(slot.damage).toBe(Number(attack.abilityDamage));
  }
}

function verifyFace(d: Definition, p: Print, raw: SourceFace) {
  expect(p.setCode).toBe(raw.commodityCode);
  expect(p.collectorNumber).toBe(raw.collectionNumber);
  expect(d.name).toBe(raw.cardName);
  expect(p.text).toBe(raw.ruleText);
  if (raw.rarityText === "ACE") expect(d.ruleTags).toContain("ace_spec");
  if (d.category !== "pokemon") return;
  expect(d.hp).toBe(raw.hp);
  expect(d.attribute).toBe(Number(raw.attribute));
  expect(d.retreat).toBe(raw.retreatCost);
  expect(d.basic).toBe(false);
  expect(d.stage).toBe(raw.evolveText === "2阶进化" ? "stage2" : "stage1");
  expect(d.weakness).toEqual({ attribute: Number(raw.weaknessType), factor: 2 });
  expect(d.resistance ?? null).toEqual(
    raw.resistanceType ? { attribute: Number(raw.resistanceType), amount: 30 } : null,
  );
  expect(d.prizes).toBe(2);
  expect(d.ruleTags).toContain("ex");
  expect(d.ruleTags?.includes("tera") ?? false).toBe(raw.specialCard === "6");
  verifySlots(d, p, raw);
}
test.skipIf(!sqlite)(
  "every actually admitted print preserves original face metadata, tags and slot text",
  async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const url = pathToFileURL(sqlite!);
    url.search = "?mode=ro&immutable=1";
    const db = new DatabaseSync(url.href, { readOnly: true });
    try {
      db.exec("PRAGMA query_only=ON");
      const q = db.prepare("SELECT detail_json FROM cards WHERE id=?");
      const { body } = deriveMembership(authoringInput(sourceRoot), {});
      const prints = new Map(body.prints.map((p) => [p.printId, p]));
      const definitions = new Map<string, Definition>(
        body.revisions.map((r) => [r.definition.gameplayId, r.definition]),
      );
      for (const id of admitted.flatMap((c) => c.unique)) {
        const p = prints.get(id)!;
        const d = definitions.get(p.gameplayId)!;
        verifyFace(d, p, JSON.parse(String(q.get(toCnSourceRow(id))?.detail_json)) as SourceFace);
      }
    } finally {
      db.close();
    }
  },
);
