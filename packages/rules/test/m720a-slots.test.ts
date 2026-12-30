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
  ["GC-000766", "GC-000765", 0, 80],
  ["GC-000066", "GC-000061", 0, 180],
  ["GC-000408", null, 0, 140],
  ["GC-000801", "GC-000798", 1, 60],
  ["GC-000417", "GC-000606", 0, 30],
  ["GC-000758", null, 0, 20],
  ["GC-000021", null, 0, 10],
  ["GC-001143", "GC-000524", 1, 90],
  ["GC-000810", "GC-000808", 0, 0],
  ["GC-000909", "GC-000908", 1, 50],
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
    if (id === "GC-000066") expect(g.s.players.A.active!.damageCounters).toBe(5);
    if (id === "GC-001143" || id === "GC-000810")
      expect(g.s.players.B.active!.conditions.exclusive?.kind).toBe("confusion");
  },
);
test("returning the last opposing Pokemon causes board loss without taking a prize", () => {
  const d = f.source("GC-000801");
  if (d.category !== "pokemon") throw Error("pokemon");
  const g = f.testGame(
    [f.source("GC-000798"), d, pack],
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
        "cn:11389",
        "cn:11518",
        "cn:11868",
        "cn:11942",
        "cn:12401",
        "cn:12472",
        "cn:12596",
        "cn:12685",
        "cn:13262",
        "cn:13301",
        "cn:13571",
        "cn:13623",
        "cn:13751",
        "cn:15567",
        "cn:15628",
        "cn:15717",
        "cn:16017",
        "cn:16063",
        "cn:16354",
        "cn:16885",
        "cn:16888",
        "cn:17363",
        "cn:17450",
        "cn:17461",
        "cn:17464",
        "cn:17558",
        "cn:18437",
        "cn:18438",
        "cn:18439",
        "cn:18440",
        "cn:18441",
        "cn:18442",
        "cn:18443",
        "cn:19369",
        "cn:19399",
        "cn:19412",
        "cn:19506",
        "cn:20009",
        "cn:20654",
        "cn:20921",
        "cn:21111",
        "cn:21273",
        "cn:21881",
        "cn:22037",
        "cn:22356",
        "cn:22823",
        "cn:22906",
      ];
      const mirrors = [
        "cn:11570",
        "cn:11709",
        "cn:12032",
        "cn:12095",
        "cn:12145",
        "cn:12208",
        "cn:12404",
        "cn:12846",
        "cn:12961",
        "cn:13414",
        "cn:13530",
        "cn:13656",
        "cn:13708",
        "cn:15788",
        "cn:15903",
        "cn:16584",
        "cn:16757",
        "cn:17704",
        "cn:17715",
        "cn:17718",
        "cn:17880",
        "cn:17891",
        "cn:17894",
        "cn:19622",
        "cn:19644",
        "cn:19656",
        "cn:19793",
        "cn:19815",
        "cn:19827",
        "cn:20291",
        "cn:20489",
        "cn:21002",
        "cn:21160",
        "cn:21209",
        "cn:21909",
        "cn:21934",
        "cn:22114",
        "cn:22994",
        "cn:23074",
      ];
      for (const [ids, digest] of [
        [unique, "ac12cea9f2432f71f7cc0935643c7e964b58bf86ae93eb2cac67ad6cd11707ab"],
        [
          [...unique, ...mirrors],
          "01756bc05c63e7a1c2cc9d6ff82e3549f1fb70ad73f181cb1349d17da0fc1f43",
        ],
      ] as const) {
        const rows = [...ids]
          .map((id) => Number(id.slice(3)))
          .sort((a, b) => a - b)
          .map((id) => Object.values(q.get(id)!));
        expect(createHash("sha256").update(JSON.stringify(rows)).digest("hex")).toBe(digest);
      }
    } finally {
      db.close();
    }
  },
);
