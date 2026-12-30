import { comparePrintId, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { cohortShard, evidenceOwner } from "./helpers/silver-cohorts.js";
import { findScriptResolutionErrors } from "@open-poke-dojo/engine";
import { DEFAULT_RULE_SCRIPTS } from "../src/index.js";

const ids = `
GC-000001 GC-000003 GC-000004 GC-000005 GC-000006 GC-000008
GC-000012 GC-000016 GC-000022 GC-000023 GC-000024 GC-000025
GC-000030 GC-000031 GC-000037 GC-000038 GC-000046 GC-000047
GC-000052 GC-000059 GC-000063 GC-000064 GC-000065 GC-000076
GC-000077 GC-000078 GC-000085 GC-000086 GC-000090 GC-000091
GC-000092 GC-000094 GC-000097 GC-000099 GC-000105 GC-000106
GC-000107 GC-000108 GC-000111 GC-000114 GC-000125 GC-000128
GC-000129 GC-000130 GC-000133 GC-000136 GC-000138 GC-000140
GC-000144 GC-000146 GC-000154 GC-000156 GC-000159 GC-000162
GC-000163 GC-000170 GC-000192 GC-000198 GC-000200 GC-000209
GC-000213 GC-000219 GC-000220 GC-000225 GC-000228 GC-000232
GC-000233 GC-000235 GC-000237 GC-000238 GC-000244 GC-000245
GC-000249 GC-000250 GC-000252 GC-000253 GC-000254 GC-000255
GC-000257 GC-000260 GC-000261 GC-000262 GC-000264 GC-000267
GC-000270 GC-000277 GC-000278 GC-000282 GC-000285 GC-000290
GC-000294 GC-000296 GC-000299 GC-000301 GC-000302 GC-000305
GC-000306 GC-000307 GC-000311 GC-000313 GC-000317 GC-000325
GC-000328 GC-000329 GC-000330 GC-000332 GC-000337 GC-000342
GC-000344 GC-000345 GC-000347 GC-000348 GC-000349 GC-000353
GC-000355 GC-000357 GC-000362 GC-000363 GC-000367 GC-000369
GC-000370 GC-000378 GC-000384 GC-000389 GC-000391 GC-000392
GC-000394 GC-000397 GC-000402 GC-000407 GC-000422 GC-000428
GC-000429 GC-000436 GC-000437 GC-000438 GC-000440 GC-000451
GC-000452 GC-000454 GC-000455 GC-000462 GC-000468 GC-000470
GC-000472 GC-000480 GC-000484 GC-000486 GC-000487 GC-000491
GC-000495 GC-000496 GC-000506 GC-000512 GC-000515 GC-000516
GC-000524 GC-000526 GC-000528 GC-000529 GC-000530 GC-000531
GC-000537 GC-000540 GC-000545 GC-000546 GC-000550 GC-000565
GC-000572 GC-000574 GC-000576 GC-000578 GC-000580 GC-000581
GC-000582 GC-000583 GC-000584 GC-000589 GC-000590 GC-000591
GC-000597 GC-000598 GC-000600 GC-000603 GC-000606 GC-000607
GC-000613 GC-000615 GC-000616 GC-000618 GC-000631 GC-000633
GC-000639 GC-000644 GC-000645 GC-000646 GC-000650 GC-000655
GC-000662 GC-000663 GC-000664 GC-000667 GC-000683 GC-000685
GC-000689 GC-000692 GC-000694 GC-000695 GC-000699 GC-000703
GC-000707 GC-000710 GC-000711 GC-000716 GC-000726 GC-000730
GC-000731 GC-000732 GC-000734 GC-000739 GC-000743 GC-000744
GC-000746 GC-000749 GC-000752 GC-000765 GC-000770 GC-000775
GC-000777 GC-000778 GC-000783 GC-000784 GC-000785 GC-000786
GC-000791 GC-000793 GC-000798 GC-000803 GC-000807 GC-000814
GC-000816 GC-000820 GC-000822 GC-000827 GC-000830 GC-000835
GC-000845 GC-000847 GC-000850 GC-000851 GC-000856 GC-000865
GC-000880 GC-000882 GC-000886 GC-000889 GC-000894 GC-000898
GC-000899 GC-000900 GC-000910 GC-000912 GC-000928 GC-000930
GC-000933 GC-000937 GC-000942 GC-000951 GC-000953 GC-000956
GC-000957 GC-000970 GC-000975 GC-000979 GC-000980 GC-000982
GC-000984 GC-000987 GC-000988 GC-000990 GC-000997 GC-000999
GC-001000 GC-001005 GC-001007 GC-001009 GC-001010 GC-001012
GC-001013 GC-001014 GC-001016 GC-001017 GC-001018 GC-001020
GC-001022 GC-001023 GC-001025 GC-001026 GC-001028 GC-001031
GC-001032 GC-001034 GC-001036 GC-001041 GC-001044 GC-001046
GC-001058 GC-001059 GC-001061 GC-001062 GC-001063 GC-001065
GC-001067 GC-001078 GC-001080 GC-001093 GC-001098 GC-001103
GC-001105 GC-001109 GC-001110 GC-001113 GC-001114 GC-001119
GC-001120 GC-001121 GC-001122 GC-001125 GC-001127 GC-001136
GC-001138 GC-001146 GC-001148 GC-001149 GC-001150 GC-001154
GC-001161 GC-001166 GC-001168 GC-001170 GC-001171 GC-001173
GC-001177 GC-001181 GC-001183 GC-001190 GC-001191 GC-001195
GC-001200 GC-001209 GC-001218 GC-001219 GC-001222 GC-001224
GC-001229 GC-001237 GC-001238 GC-001251 GC-001256 GC-001258
GC-001261 GC-001263 GC-001265 GC-001271 GC-001274 GC-001277
GC-001278 GC-001281 GC-001285 GC-001288 GC-001290 GC-001294
GC-001299 GC-001302 GC-001302#13912 GC-001315 GC-001317 GC-001318
GC-001325 GC-001326 GC-001402 GC-001403 GC-001404 GC-001452
GC-001618 GC-001619 GC-001662 GC-001667 GC-001670 GC-001758
GC-001761 GC-001763 GC-001765 GC-001769 GC-001770 GC-001771
GC-001773 GC-001842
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
const printed = new Map(coverage.printIndex.map(([id, name]) => ["cn:" + id, name]));
const index = new Map(coverage.printIndex.map(([id, , , s]) => ["cn:" + id, s]));
const cohort = ids.map((cohortKey) => {
  const { gid, ...file } = cohortShard(cohortKey);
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
        expect(a.name).toBe(gid === "GC-001618" ? "原始之根" : "背盖守护");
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
                p.printId === "cn:13912" ? 2 : d.retreat,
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
    .sort((a, b) => comparePrintId(a.id, b.id));
  expect(facts).toHaveLength(396);
  expect(digest(facts.map(({ id, facts }) => ({ id: toCnSourceRow(id), facts })))).toBe(
    "c20650d0f9b065f33bb3444203a1a794090e236034271f0a035517950d02a253",
  );
});
test("all printed faces are distinct and preserve their original text and resolved scripts", () => {
  const prints = cohort
    .flatMap(({ def, prints }) => prints.map((p) => ({ def, p })))
    .sort((a, b) => comparePrintId(a.p.printId, b.p.printId));
  const rows = prints.map(({ p, def }) => {
    const body = def.category === "pokemon" ? def : def.asPokemon!;
    return [
      toCnSourceRow(p.printId),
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
  expect(digest(rows)).toBe("505dc79af1322f202978c6324e02220474a3e86147f22ead4dd17d04ab02d458");
  const bundle = {
    version: "m7.9",
    definitions: Object.fromEntries(cohort.map(({ def }) => [def.gameplayId, def])),
    prints: Object.fromEntries(
      prints.map(({ p, def }) => [p.printId, { ...p, gameplayId: def.gameplayId }]),
    ),
  };
  expect(findScriptResolutionErrors(bundle, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
});
