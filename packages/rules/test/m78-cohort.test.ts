import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { cohortShard, evidenceOwner } from "./helpers/silver-cohorts.js";
import { findScriptResolutionErrors } from "@open-poke-dojo/engine";
import { DEFAULT_RULE_SCRIPTS } from "../src/index.js";

const ids = `
P0025 P004.14671 P0041 P005.15981 P0096 P016.11379
P017.11380 P0194.15675 P0264 P029.11392 P030.11393 P033.11396
P039.13219 P043.14658 P046.11409 P0559 P056.11896 P056.18667
P0560 P057.11897 P0599 P060.17284 P0600 P0601
P061.17285 P069.11432 P070.11433 P075.21118 P077.11440 P077.17071
P078.16968 P081.11444 P082.11870 P082.12695 P0821 P0822
P083.11446 P084.11447 P0906.11208 P0906.13055 P0906.19966 P0907.11837
P0909.17067 P0909.18600 P0910 P0910.11852 P0912.11242 P0913
P0913.11863 P0913.18528 P0915 P0915.15991 P092.14733 P0920.16775
P0920.22205 P0924 P0924.14351 P093.14734 P093.17046 P0931.18059
P0933 P0933.15663 P0938 P0940.13217 P0944.12764 P0948
P0948.13058 P0949.15666 P0951.14250 P0953.16196 P0953.18586 P0956.16797
P0957.12726 P0960.13060 P0962.16809 P0965.14326 P0965.17060 P0966.16814
P0967.12766 P0967.14769 P0969.14729 P0973.14770 P0983.16808 P0996.14089
P0997 P101.13210 P102.14708 P104.17476 P109.11472 P115.14341
P115.20122 P117.17425 P118.11481 P1220 P125.18628 P126.15604
P131.11494 P143.19254 P148.14330 P162.20128 P170.18630 P177.14710
P180.16791 P181.16792 P190.15073 P191.16173 P200.12709 P205.17299
P209.14288 P210.14289 P218.16200 P220.20053 P221.20054 P225.12683
P246.14306 P247.14307 P247.16279 P247.20057 P251.16772 P255.19987
P256.16203 P256.19988 P273.16176 P274.16177 P277.22209 P279.18028
P283.15588 P285.16179 P286.12282 P287.13265 P288.18727 P304.17515
P305.17516 P308.16283 P308.16801 P316.18683 P322.13182 P322.14256
P333.18047 P349.15617 P363.18444 P364.18611 P370.13199 P371.20114
P374.16312 P375.21126 P380.18036 P397.12761 P403.12697 P404.12698
P415.12661 P428.19484 P437.18702 P447.12734 P450.19430 P453.13234
P454.13235 P479.15056 P499.22801 P507.14346 P511.22459 P512.22460
P513.22803 P514.22179 P514.22804 P515.22475 P516.22476 P522.15633
P522.18030 P523.18031 P527.15641 P530.13254 P530.16286 P535.14688
P536.14689 P543.17505 P543.22512 P546.16188 P547.14295 P554.22180
P555.22181 P556.15593 P568.15679 P569.22846 P570.18685 P570.22847
P572.22532 P573.22211 P574.12720 P575.12721 P578.16263 P580.17544
P583.15623 P588.21103 P589.22520 P590.17384 P590.22465 P595.14701
P599.17520 P600.17521 P622.22500 P623.22501 P624.14753 P625.11917
P625.16807 P633.18687 P634.12749 P634.22850 P636.13188 P637.18023
P647.16229 P657.16787 P659.15698 P661.13269 P662.13190 P662.18736
P670.16266 P679.14756 P683.19410 P694.16247 P694.19257 P695.16248
P695.19258 P710.15645 P714.20131 P722.17391 P736.16192 P737.16156
P758.12752 P759.17547 P761.13173 P762.15597 P776.22182 P779.11861
P787.17359 P809.16316 P813.18597 P814.18493 P819.17300 P820.17301
P829.18579 P846.22186 P848.14272 P850.16214 P852.18677 P860.16980
P860.18693 P872.16233 P879.21136 Y1570 Y1588 Y1600
Y393.14253 Y393.21106 Y396.11414 Y397.17539 Y398.17540 Y539.12740
Y544.18045 Y890.22198
Y1269
`
  .trim()
  .split(/\s+/u);
type SourceSlot = {
  id: string;
  n: string;
  cost: string;
  dmg: string;
  t?: string;
  sentinel?: string;
};
const read = (file: string) =>
  JSON.parse(readFileSync(new URL("../../../" + file, import.meta.url), "utf8"));
const evidence = read("docs/specs/battle-rules/data/09-rule-coverage.json") as {
  rows: SourceSlot[];
  noText: SourceSlot[];
  printIndex: [number, string, string, string[]][];
};
const slots = new Map([...evidence.rows, ...evidence.noText].map((x) => [x.id, x]));
const printed = new Map(evidence.printIndex.map(([id, , , s]) => [id, s]));
const cohort = ids.map((legacy) => {
  const { gid, ...file } = cohortShard(legacy);
  return { gid, def: file.revisions[0]!.definition, prints: file.prints, primary: file.prints[0]! };
});
const digest = (raw: unknown) => createHash("sha256").update(JSON.stringify(raw)).digest("hex");

test.each(cohort)(
  "$gid matches the source attack slots, stage and identity",
  ({ gid, def, prints, primary }) => {
    expect(def.definitionId).toBe(gid + ".v1");
    expect(def.gameplayId).toBe(gid);
    for (const p of prints) expect(p.gameplayId).toBe(gid);
    if (def.category !== "pokemon") {
      expect(gid).toBe("Y1269");
      expect(def.asPokemon?.abilities[0]?.id).toBe("F0947");
      expect(primary.slotText?.F0947).toBe(slots.get("F0947")?.t);
      return;
    }
    expect(def.basic).toBe(def.stage === "basic");
    expect(!!def.evolvesFrom).toBe(!def.basic);
    expect(!!def.skipFrom).toBe(def.stage === "stage2");
    expect(def.ruleTags).toEqual([]);
    expect(def.prizes).toBe(1);
    expect(def.abilities).toEqual([]);
    const sourceIds = printed.get(primary.printId)!.filter((id) => /^[DE]/u.test(id));
    // The old matrix reports a 20-damage Seed Bomb. Only 13055 was corrected to 10.
    expect(def.attacks.map((a) => a.id)).toEqual(
      sourceIds.map((id) => (primary.printId === 13055 && id === "D1439" ? "D0630" : id)),
    );
    for (const a of def.attacks) {
      const slot = slots.get(a.id)!;
      expect([a.name, a.cost.join(","), primary.slotText?.[a.id] ?? "none"]).toEqual([
        slot.n,
        slot.cost,
        slot.t ?? slot.sentinel,
      ]);
      const damage = slot.dmg === "none" || slot.dmg.endsWith("×") ? 0 : parseInt(slot.dmg, 10);
      expect(a.damage).toBe(a.id === "E1747" ? 40 : damage);
      if (slot.sentinel === "none")
        expect(Object.keys(a).sort()).toEqual(["cost", "damage", "id", "name"]);
    }
  },
);

test("the 260 Pokémon match the independent seven-column extract and visually checked predecessors", () => {
  const data = cohort
    .flatMap(({ def: d, primary: p }) =>
      d.category === "pokemon"
        ? [
            {
              id: p.printId,
              row: [
                p.printId,
                d.name,
                p.setCode,
                p.collectorNumber,
                d.stage,
                d.evolvesFrom ?? null,
                d.skipFrom ?? null,
                d.hp,
                d.attribute,
                d.weakness,
                d.resistance,
                d.retreat,
                d.attacks.map((a) => [
                  a.name,
                  a.cost,
                  slots.get(p.printId === 13055 && a.id === "D0630" ? "D1439" : a.id)!.dmg,
                  p.slotText?.[a.id] ?? "none",
                ]),
              ],
            },
          ]
        : [],
    )
    .sort((a, b) => a.id - b.id);
  expect(data).toHaveLength(260);
  expect(digest(data.map((x) => x.row))).toBe(
    "7202ef38d3e49975512bd73353001ce8be6eb4e2264d62043487bb2f827f636f",
  );
});
test("each of the 521 prints agrees with the SQLite projection and every executable behavior resolves", () => {
  const prints = cohort
    .flatMap(({ def, prints }) => prints.map((p) => ({ p, def })))
    .sort((a, b) => a.p.printId - b.p.printId);
  const rows = prints.map(({ p, def }) => {
    const body = def.category === "pokemon" ? def : def.asPokemon!;
    return [
      p.printId,
      evidenceOwner(p),
      p.setCode,
      p.collectorNumber,
      p.text ?? null,
      body.attacks.map((a) => p.slotText?.[a.id] ?? "none"),
      body.abilities.map((a) => p.slotText?.[a.id]),
    ];
  });
  expect(new Set(ids).size).toBe(261);
  expect(new Set(prints.map(({ p }) => p.printId)).size).toBe(521);
  expect(new Set(prints.map(({ p }) => p.setCode + "/" + p.collectorNumber)).size).toBe(521);
  // The source projection canonicalizes empty ruleText to null, as printFor omits it.
  expect(digest(rows)).toBe("9644a994683269b68f83b037ff49fda6bd7fe93581f70941f7ed88f55feb6d99");
  const bundle = {
    version: "m7.8",
    definitions: Object.fromEntries(cohort.map(({ def }) => [def.gameplayId, def])),
    prints: Object.fromEntries(
      prints.map(({ p, def }) => [p.printId, { ...p, gameplayId: def.gameplayId }]),
    ),
  };
  expect(findScriptResolutionErrors(bundle, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
});

test("every eligible effect of the simple batch is fully covered by its printed sentence", () => {
  const parents = new Set(
    "P736.16192 P813.18597 P016.11379 P403.12697 P220.20053 P069.11432 P535.14688 P0821 P622.22500 P588.21103 P633.18687 P273.16176 P0559".split(
      " ",
    ),
  );
  const conditions: Record<string, string> = {
    睡眠: "sleep",
    中毒: "poison",
    混乱: "confusion",
    灼伤: "burn",
  };
  const categories: Record<string, string> = {
    基本能量: "basic_energy",
    能量: "energy",
    宝可梦: "pokemon",
    支援者: "supporter",
  };
  let moves = 0,
    vanilla = 0;
  for (const { gid, def, primary } of cohort) {
    if (def.category !== "pokemon" || parents.has(gid)) continue;
    if (!primary.slotText) {
      vanilla++;
      expect(def.basic).toBe(false);
    }
    for (const { id, name, cost, damage, ...effects } of def.attacks) {
      const text = primary.slotText?.[id];
      if (!text) continue;
      moves++;
      const [n, per] = text.match(/\d+/gu)?.map(Number) ?? [];
      const word = Object.keys(conditions).find((k) => text.includes("【" + k + "】"));
      if (text.startsWith("抛掷")) expect(effects).toEqual({ coin: { count: n, per } });
      else if (text.startsWith("给这只")) expect(effects).toEqual({ recoil: { user: n } });
      else if (text.startsWith("从自己"))
        expect(effects).toEqual({ a5Effect: [{ kind: "draw_cards", side: "self", count: n }] });
      else if (word)
        expect(effects).toEqual({
          a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: conditions[word] } }],
        });
      else if (text.startsWith("选择自己牌库")) {
        const filter = Object.keys(categories).find((k) => text.includes("张" + k + "，"));
        expect(effects).toEqual({
          a5Effect: [
            { kind: "search_deck", max: n, filter: categories[filter!], reveal: true },
            { kind: "shuffle_deck" },
          ],
        });
      } else if (text.startsWith("给对手的1只备战"))
        expect({ damage, ...effects }).toEqual({
          damage: per,
          targets: { zone: "opponent_bench" },
        });
      else throw Error("unclassified attack " + name + " cost " + cost.join(","));
    }
  }
  expect([vanilla, moves]).toEqual([59, 192]);
});
