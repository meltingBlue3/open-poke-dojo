import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, test } from "vitest";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";
import { basic } from "./duel.js";
import { check, hit, pass, testGame } from "./m71-fixture.js";

const admitted = [
  14286, 15668, 16036, 16114, 16178, 16350, 16366, 16368, 16371, 16984, 17561, 17562, 18580, 18697,
  18763, 18764, 19218, 19232, 19513, 19954, 20165, 20180, 20213, 20747,
];
const mirrors = [
  14447, 14562, 16437, 16582, 16595, 16597, 16610, 16755, 16768, 16770, 17798, 17799, 17974, 17975,
  18845, 18949, 19000, 19001, 19022, 19126, 19177, 19178, 19738, 19909, 20428, 20626,
];
const predecessors = [19953, 20745, 18643, 14285, 16176, 16177, 18579];

test("all selected primary and alternate prints and natural evolution chains are in Standard", () => {
  const root = fileURLToPath(new URL("../../../content/source/", import.meta.url));
  const { body } = deriveMembership(authoringInput(root), false);
  const standard = body.formats.find((f) => f.id === "standard")!;
  const enabled = new Set(standard.playablePrintIds);
  const gids = new Set(admitted.map((id) => body.prints.find((p) => p.printId === id)!.gameplayId));
  expect(gids.size).toBe(15);
  for (const id of [...admitted, ...predecessors]) expect(enabled.has(id), String(id)).toBe(true);
});

const sqlite = process.env.OPD_BATCH_SQLITE;
test.skipIf(!sqlite)(
  "independent original seven-column projection of registered prints and catalog mirrors",
  async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const url = pathToFileURL(sqlite!);
    url.search = "?mode=ro&immutable=1";
    const db = new DatabaseSync(url.href, { readOnly: true });
    try {
      db.exec("PRAGMA query_only=ON");
      const q = db.prepare(
        "SELECT id,name,yoren_code,card_type,commodity_code,list_json,detail_json FROM cards WHERE id=?",
      );
      for (const [ids, hash] of [
        [admitted, "753f33092c00513b51b36e878c36d21965967660a9414f2e53f6db4255312d17"],
        [
          [...admitted, ...mirrors],
          "1fed1c5e95dfac2d6b18718eb21a7d99c7c2428cab3d1e6e428fba92f3ed4030",
        ],
      ] as const) {
        const rows = [...ids].sort((a, b) => a - b).map((id) => Object.values(q.get(id)!));
        expect(createHash("sha256").update(JSON.stringify(rows)).digest("hex")).toBe(hash);
      }
    } finally {
      db.close();
    }
  },
);

// Counterexample to approximating Sylveon's player-scoped printed-name history with an entity lock.
test("a native slot lock does not prevent a second Pokemon from using the same named attack", () => {
  const move = {
    id: "named",
    name: "named attack",
    damage: 0,
    cost: [],
    a5Effect: [{ kind: "behavior", id: "std.lock-executed-slot-next-turn" }],
  } as const;
  const moves = [{ ...move, cost: [], a5Effect: [...move.a5Effect] }];
  const first = basic("first", { retreat: 0, attacks: moves }),
    second = basic("second", { attacks: moves });
  testGame(
    [first, second],
    [
      hit(move.id),
      pass,
      check((_, g) => expect(g.actions()).not.toContainEqual({ kind: "attack", attack: move.id })),
      { act: { kind: "retreat", bench: 0, discard: [] } },
      check((_, g) => expect(g.actions()).toContainEqual({ kind: "attack", attack: move.id })),
      hit(move.id),
    ],
    { bench: { A: [1] } },
  );
});

test("copying the named body twice across turns also bypasses the ordinary slot lock", () => {
  const base = basic("body", {
    attacks: [
      {
        id: "named",
        name: "named attack",
        damage: 10,
        cost: [],
        a5Effect: [{ kind: "behavior", id: "std.lock-executed-slot-next-turn" }],
      },
    ],
  });
  const copy = basic("copier", {
    attacks: [{ id: "copy", name: "copy", damage: 0, cost: [], copy: { from: "opponent" } }],
  });
  const choose = { decide: ["A", { kind: "resolve", index: 0 }] } as const;
  testGame(
    [copy],
    [
      hit("copy"),
      { decide: [...choose.decide] },
      pass,
      hit("copy"),
      { decide: [...choose.decide] },
      check((s) => expect(s.players.B.active!.damageCounters).toBe(2)),
    ],
    { B: [base] },
  );
});
