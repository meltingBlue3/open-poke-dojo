import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { cohortShard, evidenceOwner } from "./helpers/silver-cohorts.js";
import { findScriptResolutionErrors } from "@open-poke-dojo/engine";
import { DEFAULT_RULE_SCRIPTS } from "../src/index.js";

const ids = `
P001.11364 P0019 P002.11365 P0020 P0023 P0029
P004.14646 P005.11368 P0064 P0064.17451 P007.11370 P007.14647
P011.11374 P0120 P0145 P0155 P0179 P0180
P0194.17099 P0246 P025.13207 P025.13927 P025.21875 P0343
P0344 P0349 P0375 P039.11402 P041.15672 P041.17499
P042.11405 P042.17500 P044.14659 P0443 P0496 P0504
P0510 P0531 P0532 P0533.22506 P056.20049 P057.14304
P057.18668 P057.20050 P058.14086 P059.13180 P0594 P060.11423
P061.11424 P062.11425 P0742 P076.21119 P077.16967 P078.11441
P078.16779 P081.11869 P090.11453 P0906.17066 P0907 P091.11454
P0910.18521 P0912.17068 P0912.18618 P0915.13274 P0915.15278 P0917
P0917.13176 P0917.14243 P0918.14244 P0919 P092.17045 P0920.15681
P0921.13061 P0921.14091 P0921.16793 P0922.12702 P0922.14276 P0923.14277
P0924.13918 P0924.17063 P0924.18741 P0926 P0926.16271 P0928.14245
P0929.14246 P0932.15276 P0932.15662 P0935 P0935.14258 P0935.17416
P0937 P0938.13215 P0938.15636 P0939.14280 P0939.17446 P0940.17370
P0940.18032 P0941 P0942.12753 P0942.13766 P0946 P0949
P0949.16777 P095.15654 P0950 P0951 P0953 P0955.13227
P0955.15647 P0955.16030 P0955.17469 P0956 P0956.13228 P0957.13913
P0957.17056 P0958.12727 P096.17453 P0960 P0960.16235 P0961.14267
P0962.14319 P0965.18710 P0967.14336 P0969.15987 P0969.17494 P0969.18680
P0971.14714 P0973.14731 P0974.17442 P0975.17443 P0986.16308 P0992
P0993.16339 P0999.12304 P0999.14302 P0999.15986 P100.11463 P1007
P1007.16804 P1008 P1008.15511 P1011.17533 P1017 P102.11465
P102.17378 P108.11471 P111.11474 P112.17479 P113.11298 P115.16988
P116.17424 P117.15614 P123.14240 P126.19976 P128.11491 P128.16815
P133.14095 P133.16816 P134.11497 P135.11498 P136.11499 P137.15688
P145.18029 P148.11511 P158.16218 P159.16219 P163.16325 P176.18644
P180.13212 P180.17055 P183.13197 P183.18034 P184.13198 P184.16785
P184.18035 P185.11278 P187.13164 P193.19953 P193.20745 P196.14287
P203.13259 P203.16259 P204.11828 P205.11922 P206.16327 P206.20129
P213.14661 P214.12659 P214.16175 P215.17429 P226.18026 P227.17514
P229.11849 P232.14719 P233.15689 P245.19377 P246.20056 P248.14069
P261.16304 P261.17502 P262.16305 P271.20734 P283.13169 P285.12281
P286.16180 P288.13266 P293.15694 P294.15695 P300.16330 P303.16311
P307.11899 P307.17483 P307.22201 P311.14699 P324.16205 P328.18670
P331.11830 P332.11831 P333.14343 P335.13268 P338.14291 P339.13232
P345.18572 P349.17433 P352.19255 P366.20008 P372.20115 P379.18044
P381.13221 P381.18451 P387.16183 P388.16184 P390.16206 P391.16207
P403.16244 P404.16245 P418.12684 P419.22185 P425.18650 P432.18050
P436.18701 P441.16332 P444.14724 P447.21128 P449.17296 P453.17485
P463.16322 P467.15605 P469.20746 P476.14750 P479.12700 P485.19459
P506.22861 P507.22862 P511.15591 P513.15607 P515.15620 P519.22528
P520.16334 P521.22530 P529.13236 P529.21129 P546.14294 P546.22793
P548.22461 P554.14673 P555.22469 P559.19249 P561.22193 P562.22825
P564.18614 P573.22533 P577.16262 P581.17545 P581.22812 P582.22813
P583.22814 P586.22796 P587.22487 P589.21134 P595.17386 P595.22819
P596.14702 P599.22854 P600.22855 P602.22488 P603.14704 P604.22490
P605.22194 P605.22498 P606.22499 P607.13185 P607.17410 P608.13186
P608.22471 P609.13187 P610.22525 P611.22526 P613.14261 P615.18616
P615.22485 P616.22367 P617.22798 P620.22839 P622.16287 P623.16288
P628.18479 P628.22866 P631.14146 P632.18019 P633.12748 P633.22849
P634.18688 P640.22174 P641.18051 P656.12686 P657.16231 P660.15659
P661.18735 P664.17388 P665.17389 P668.12675 P668.19362 P673.14242
P674.18675 P674.21131 P675.18690 P676.19489 P677.18658 P686.14744
P693.11860 P701.19490 P702.11886 P702.12723 P702.14296 P708.21104
P716.18037 P723.11834 P725.16211 P734.13270 P735.13271 P736.18577
P740.13238 P741.18038 P742.16268 P749.20760 P750.20761 P757.18594
P761.15596 P767.14691 P777.14325 P777.22189 P779.18617 P780.14335
P781.19240 P807.16252 P807.18639 P819.14765 P821.13272 P822.13273
P824.15598 P825.15599 P827.14747 P835.21120 P838.16294 P840.17400
P840.17532 P840.19963 P842.18720 P845.18056 P847.22187 P848.14707
P852.15660 P854.12724 P854.13912 P871.14274 P873.16234 P874.11909
P884.18706 P884.19463 Y1245 Y1245.12680 Y1245.12731 Y1302.17439
Y1525 Y1526 Y1581 Y1589 Y1592 Y393.11400
Y394.21107 Y395.12729 Y396.12730 Y399.11437 Y400.11438 Y402.11466
Y402.19339 Y712.11468
`
  .trim()
  .split(/\s+/u);
type Slot = { id: string; n: string; t?: string; sentinel?: string; cost: string; dmg: string };
const read = (f: string) =>
  JSON.parse(readFileSync(new URL("../../../" + f, import.meta.url), "utf8"));
const coverage = read("docs/specs/battle-rules/data/09-rule-coverage.json") as {
  rows: Slot[];
  noText: Slot[];
  printIndex: [number, string, string, string[]][];
};
const slots = new Map([...coverage.rows, ...coverage.noText].map((s) => [s.id, s]));
const printed = new Map(coverage.printIndex.map(([id, name]) => [id, name]));
const index = new Map(coverage.printIndex.map(([id, , , s]) => [id, s]));
const cohort = ids.map((legacy) => {
  const { gid, ...file } = cohortShard(legacy);
  const def = file.revisions[0]!.definition;
  return { gid, def, prints: file.prints, primary: file.prints[0]! };
});
const digest = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const comma = (s?: string) => s?.replaceAll("，", ",");
function damage(slot: Slot) {
  if (slot.dmg.endsWith("×")) return 0;
  if (slot.dmg !== "none") return parseInt(slot.dmg, 10);
  const direct =
    /^(?:给对手的1只(?:备战)?宝可梦,|选择对手的1只备战宝可梦,将其与战斗宝可梦互换。然后,给新出场的宝可梦)造成(\d+)点?伤害。/u.exec(
      comma(slot.t) ?? "",
    );
  return Number(direct?.[1] ?? 0);
}
test.each(cohort)(
  "$gid uses the exact print identity, stage, costs, damage and ability slots",
  ({ gid, def, prints }) => {
    expect(def.gameplayId).toBe(gid);
    expect(def.definitionId).toBe(gid + ".v1");
    for (const p of prints) {
      expect(p.gameplayId).toBe(gid);
      expect(printed.get(p.printId)).toBe(def.name);
      const ids = index.get(p.printId)!;
      if (def.category !== "pokemon") {
        if (def.category !== "trainer") throw Error("unexpected non-Pokémon");
        const f = def.asPokemon!,
          a = f.abilities[0]!;
        expect(f).toMatchObject({
          basic: true,
          stage: "basic",
          hp: 60,
          immuneConditions: true,
          cannotRetreat: true,
        });
        expect(ids[0]?.split(".")[0]).toBe(a.id);
        expect(comma(slots.get(a.id)?.t)).toContain(comma(p.slotText?.[a.id]));
        expect(a.name).toBe(gid === "Y1525" ? "原始之根" : "背盖守护");
        continue;
      }
      expect(def.basic).toBe(def.stage === "basic");
      expect(!!def.evolvesFrom).toBe(!def.basic);
      expect(!!def.skipFrom).toBe(def.stage === "stage2");
      expect(def.prizes).toBe(1);
      expect(def.abilities.map((a) => a.id)).toEqual(ids.filter((id) => /^F\d/u.test(id)));
      expect(def.attacks.map((a) => a.id)).toEqual(ids.filter((id) => /^[DE]\d/u.test(id)));
      for (const a of def.abilities) {
        const slot = slots.get(a.id)!;
        expect([a.name, p.slotText?.[a.id]]).toEqual([slot.n, slot.t]);
      }
      for (const a of def.attacks) {
        const slot = slots.get(a.id)!;
        expect([
          a.name,
          a.cost.join(",") || "0",
          a.damage,
          comma(p.slotText?.[a.id]) ?? "none",
        ]).toEqual([slot.n, slot.cost, damage(slot), comma(slot.t) ?? slot.sentinel]);
        if (slot.sentinel === "none")
          expect(Object.keys(a).sort()).toEqual(["cost", "damage", "id", "name"]);
      }
    }
  },
);
test("source facts and printed evolution names agree with the reviewed extract", () => {
  const facts = cohort
    .flatMap(({ def: d, primary: p }) =>
      d.category === "pokemon"
        ? [
            {
              id: p.printId,
              facts: [
                d.hp,
                d.attribute,
                // Preserve the pre-correction extract. M7.22b checks the printed retreat of 1.
                p.printId === 13912 ? 2 : d.retreat,
                d.stage,
                d.weakness,
                d.resistance,
                d.ruleTags,
                d.evolvesFrom ?? null,
                d.skipFrom ?? null,
              ],
            },
          ]
        : [],
    )
    .sort((a, b) => a.id - b.id);
  expect(facts).toHaveLength(396);
  expect(digest(facts)).toBe("c20650d0f9b065f33bb3444203a1a794090e236034271f0a035517950d02a253");
});
test("all printed faces are distinct and preserve their original text and resolved scripts", () => {
  const prints = cohort
    .flatMap(({ def, prints }) => prints.map((p) => ({ def, p })))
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
  expect(new Set(ids).size).toBe(398);
  expect(prints).toHaveLength(757);
  expect(new Set(prints.map(({ p }) => p.printId)).size).toBe(757);
  expect(new Set(prints.map(({ p }) => p.setCode + "/" + p.collectorNumber)).size).toBe(757);
  expect(digest(rows)).toBe("188928398a9940c94c69668d3f9600e1d9f3653abfff704ba74c8e50d6bc41bf");
  const bundle = {
    version: "m7.9",
    definitions: Object.fromEntries(cohort.map(({ def }) => [def.gameplayId, def])),
    prints: Object.fromEntries(
      prints.map(({ p, def }) => [p.printId, { ...p, gameplayId: def.gameplayId }]),
    ),
  };
  expect(findScriptResolutionErrors(bundle, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
});
