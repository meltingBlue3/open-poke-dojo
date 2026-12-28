import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { expect, test } from "vitest";
import { Energy, type CardDefinition } from "@open-poke-dojo/engine";
import { identity } from "./duel.js";
import { evolve, opening } from "./m710-fixture.js";
import * as f from "./m71-fixture.js";
const pack: CardDefinition = {
  ...identity("Four units"),
  category: "energy",
  basic: false,
  energyProfile: { units: Array.from({ length: 4 }, () => Object.values(Energy)) },
};
const slots = [
  ["P367.20009", "P366.20008", 0, 80],
  ["P026.11389", "P025.11388", 0, 180],
  ["P0976.15628", null, 0, 140],
  ["P419.12685", "P418.12684", 1, 60],
  ["P0982.13262", "P206.16327", 0, 30],
  ["P358.17363", null, 0, 20],
  ["P0063.17450", null, 0, 10],
  ["P700.17464", "P133.14095", 1, 90],
  ["P426.21881", "P425.21880", 0, 0],
  ["P528.22823", "P527.22822", 1, 50],
] as const;
test.each(slots)(
  "%s non-movement attack, using its real predecessor and printed damage",
  (id, parent, i, damage) => {
    const d = f.source(id);
    if (d.category !== "pokemon") throw Error("expected pokemon");
    const g = f.testGame(parent ? [f.source(parent), d, pack] : [d, pack], [
      f.attach(pack),
      ...(parent ? [...opening, evolve(d)] : []),
      f.hit(d.attacks[i]!.id),
    ]);
    expect(g.s.players.B.active!.damageCounters).toBe(damage / 10);
    if (id === "P026.11389") expect(g.s.players.A.active!.damageCounters).toBe(5);
    if (id === "P700.17464" || id === "P426.21881")
      expect(g.s.players.B.active!.conditions.exclusive?.kind).toBe("confusion");
  },
);
test("returning the last opposing Pokemon causes board loss without taking a prize", () => {
  const d = f.source("P419.12685");
  if (d.category !== "pokemon") throw Error("pokemon");
  const g = f.testGame(
    [f.source("P418.12684"), d, pack],
    [f.attach(pack), ...opening, evolve(d), f.hit(d.attacks[0]!.id)],
    { tape: [true] },
  );
  expect(g.s.players.B.active).toBeNull();
  expect(g.s.events.some((e) => e.type === "knockout")).toBe(false);
  expect(g.s.pendingPrizes.length).toBe(0);
  expect(g.s.next.type).toBe("ended");
});
const frozen = process.env.OPD_BATCH_SQLITE;
test.skipIf(!frozen)(
  "all reviewed G/H/I seven-column rows include alternate artwork and same-number mirror evidence",
  async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const url = pathToFileURL(frozen!);
    url.search = "?mode=ro&immutable=1";
    const db = new DatabaseSync(url.href, { readOnly: true });
    try {
      db.exec("PRAGMA query_only=ON");
      const q = db.prepare(
        "SELECT id,name,yoren_code,card_type,commodity_code,list_json,detail_json FROM cards WHERE id=?",
      );
      const unique = [
        11389, 11518, 11868, 11942, 12401, 12472, 12596, 12685, 13262, 13301, 13571, 13623, 13751,
        15567, 15628, 15717, 16017, 16063, 16354, 16885, 16888, 17363, 17450, 17461, 17464, 17558,
        18437, 18438, 18439, 18440, 18441, 18442, 18443, 19369, 19399, 19412, 19506, 20009, 20654,
        20921, 21111, 21273, 21881, 22037, 22356, 22823, 22906,
      ];
      const mirrors = [
        11570, 11709, 12032, 12095, 12145, 12208, 12404, 12846, 12961, 13414, 13530, 13656, 13708,
        15788, 15903, 16584, 16757, 17704, 17715, 17718, 17880, 17891, 17894, 19622, 19644, 19656,
        19793, 19815, 19827, 20291, 20489, 21002, 21160, 21209, 21909, 21934, 22114, 22994, 23074,
      ];
      for (const [ids, digest] of [
        [unique, "ac12cea9f2432f71f7cc0935643c7e964b58bf86ae93eb2cac67ad6cd11707ab"],
        [
          [...unique, ...mirrors],
          "01756bc05c63e7a1c2cc9d6ff82e3549f1fb70ad73f181cb1349d17da0fc1f43",
        ],
      ] as const) {
        const rows = [...ids].sort((a, b) => a - b).map((id) => Object.values(q.get(id)!));
        expect(createHash("sha256").update(JSON.stringify(rows)).digest("hex")).toBe(digest);
      }
    } finally {
      db.close();
    }
  },
);
