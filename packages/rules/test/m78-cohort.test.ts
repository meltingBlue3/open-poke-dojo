import { comparePrintId, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { cohortShard, evidenceOwner } from "./helpers/silver-cohorts.js";
import { findScriptResolutionErrors } from "@open-poke-dojo/engine";
import { DEFAULT_RULE_SCRIPTS } from "../src/index.js";

const ids = `
GC-000007 GC-000013 GC-000014 GC-000018 GC-000027 GC-000042
GC-000044 GC-000050 GC-000069 GC-000070 GC-000071 GC-000075
GC-000087 GC-000096 GC-000101 GC-000121 GC-000122 GC-000124
GC-000126 GC-000127 GC-000139 GC-000141 GC-000142 GC-000143
GC-000145 GC-000150 GC-000151 GC-000155 GC-000157 GC-000160
GC-000164 GC-000169 GC-000176 GC-000177 GC-000179 GC-000180
GC-000182 GC-000184 GC-000195 GC-000195#13055 GC-000199 GC-000201
GC-000207 GC-000208 GC-000210 GC-000211 GC-000216 GC-000221
GC-000222 GC-000223 GC-000224 GC-000229 GC-000243 GC-000246
GC-000247 GC-000256 GC-000258 GC-000272 GC-000273 GC-000275
GC-000280 GC-000281 GC-000295 GC-000304 GC-000315 GC-000319
GC-000320 GC-000327 GC-000333 GC-000338 GC-000339 GC-000350
GC-000352 GC-000364 GC-000371 GC-000374 GC-000376 GC-000381
GC-000383 GC-000385 GC-000388 GC-000398 GC-000418 GC-000432
GC-000433 GC-000459 GC-000471 GC-000477 GC-000482 GC-000490
GC-000492 GC-000497 GC-000498 GC-000504 GC-000509 GC-000511
GC-000520 GC-000533 GC-000541 GC-000548 GC-000558 GC-000566
GC-000573 GC-000575 GC-000585 GC-000587 GC-000595 GC-000604
GC-000610 GC-000611 GC-000622 GC-000624 GC-000625 GC-000630
GC-000647 GC-000651 GC-000653 GC-000654 GC-000656 GC-000658
GC-000659 GC-000660 GC-000668 GC-000669 GC-000672 GC-000675
GC-000684 GC-000686 GC-000688 GC-000691 GC-000693 GC-000704
GC-000705 GC-000713 GC-000714 GC-000718 GC-000724 GC-000725
GC-000736 GC-000748 GC-000763 GC-000764 GC-000768 GC-000769
GC-000771 GC-000773 GC-000776 GC-000788 GC-000790 GC-000792
GC-000795 GC-000812 GC-000818 GC-000825 GC-000832 GC-000834
GC-000836 GC-000857 GC-000876 GC-000881 GC-000887 GC-000888
GC-000891 GC-000892 GC-000893 GC-000895 GC-000896 GC-000901
GC-000902 GC-000905 GC-000907 GC-000914 GC-000915 GC-000917
GC-000919 GC-000923 GC-000924 GC-000929 GC-000931 GC-000938
GC-000941 GC-000944 GC-000960 GC-000962 GC-000963 GC-000964
GC-000968 GC-000969 GC-000971 GC-000973 GC-000977 GC-000978
GC-000983 GC-000989 GC-000991 GC-000992 GC-000993 GC-000996
GC-001004 GC-001006 GC-001045 GC-001047 GC-001049 GC-001052
GC-001053 GC-001064 GC-001066 GC-001068 GC-001069 GC-001075
GC-001087 GC-001099 GC-001101 GC-001104 GC-001106 GC-001107
GC-001117 GC-001130 GC-001134 GC-001139 GC-001140 GC-001141
GC-001142 GC-001157 GC-001160 GC-001165 GC-001172 GC-001174
GC-001196 GC-001197 GC-001199 GC-001202 GC-001217 GC-001221
GC-001231 GC-001243 GC-001248 GC-001249 GC-001252 GC-001254
GC-001266 GC-001289 GC-001293 GC-001296 GC-001300 GC-001307
GC-001308 GC-001316 GC-001324 GC-001655 GC-001666 GC-001675
GC-001759 GC-001760 GC-001764 GC-001767 GC-001768 GC-001806
GC-001807 GC-001866
GC-001426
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
const printed = new Map(evidence.printIndex.map(([id, , , s]) => ["cn:" + id, s]));
const cohort = ids.map((cohortKey) => {
  const { gid, ...file } = cohortShard(cohortKey);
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
      expect(gid).toBe("GC-001426");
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
      sourceIds.map((id) => (primary.printId === "cn:13055" && id === "D1439" ? "D0630" : id)),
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
                toCnSourceRow(p.printId),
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
                  slots.get(p.printId === "cn:13055" && a.id === "D0630" ? "D1439" : a.id)!.dmg,
                  p.slotText?.[a.id] ?? "none",
                ]),
              ],
            },
          ]
        : [],
    )
    .sort((a, b) => comparePrintId(a.id, b.id));
  expect(data).toHaveLength(260);
  expect(digest(data.map((x) => x.row))).toBe(
    "7202ef38d3e49975512bd73353001ce8be6eb4e2264d62043487bb2f827f636f",
  );
});
test("each of the 521 prints agrees with the SQLite projection and every executable behavior resolves", () => {
  const prints = cohort
    .flatMap(({ def, prints }) => prints.map((p) => ({ p, def })))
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
  expect(new Set(ids).size).toBe(261);
  expect(new Set(prints.map(({ p }) => p.printId)).size).toBe(521);
  expect(new Set(prints.map(({ p }) => p.setCode + "/" + p.collectorNumber)).size).toBe(521);
  // The source projection canonicalizes empty ruleText to null, as printFor omits it.
  expect(digest(rows)).toBe("fa21f84f7640c330c1f1c1202915e7923a807ff06e8158c05aba78afd30b4e23");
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
    "GC-001172 GC-001248 GC-000042 GC-000790 GC-000624 GC-000150 GC-000917 GC-000179 GC-001045 GC-000989 GC-001064 GC-000668 GC-000121".split(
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
