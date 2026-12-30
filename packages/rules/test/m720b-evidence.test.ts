import {
  assertFrozenSourceEvidence,
  frozenSource as sqlite,
} from "./helpers/frozen-source-evidence.js";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";
import { basic } from "./duel.js";
import { check, hit, pass, testGame } from "./m71-fixture.js";

const admitted = [
  "cn:14286",
  "cn:15668",
  "cn:16036",
  "cn:16114",
  "cn:16178",
  "cn:16350",
  "cn:16366",
  "cn:16368",
  "cn:16371",
  "cn:16984",
  "cn:17561",
  "cn:17562",
  "cn:18580",
  "cn:18697",
  "cn:18763",
  "cn:18764",
  "cn:19218",
  "cn:19232",
  "cn:19513",
  "cn:19954",
  "cn:20165",
  "cn:20180",
  "cn:20213",
  "cn:20747",
];
const mirrors = [
  "cn:14447",
  "cn:14562",
  "cn:16437",
  "cn:16582",
  "cn:16595",
  "cn:16597",
  "cn:16610",
  "cn:16755",
  "cn:16768",
  "cn:16770",
  "cn:17798",
  "cn:17799",
  "cn:17974",
  "cn:17975",
  "cn:18845",
  "cn:18949",
  "cn:19000",
  "cn:19001",
  "cn:19022",
  "cn:19126",
  "cn:19177",
  "cn:19178",
  "cn:19738",
  "cn:19909",
  "cn:20428",
  "cn:20626",
];
const predecessors = [
  "cn:19953",
  "cn:20745",
  "cn:18643",
  "cn:14285",
  "cn:16176",
  "cn:16177",
  "cn:18579",
];

test("all selected primary and alternate prints and natural evolution chains are in Standard", () => {
  const root = fileURLToPath(new URL("../../../content/source/", import.meta.url));
  const { body } = deriveMembership(authoringInput(root), false);
  const standard = body.formats.find((f) => f.id === "standard")!;
  const enabled = new Set(standard.playablePrintIds);
  const gids = new Set(admitted.map((id) => body.prints.find((p) => p.printId === id)!.gameplayId));
  expect(gids.size).toBe(15);
  for (const id of [...admitted, ...predecessors]) expect(enabled.has(id), String(id)).toBe(true);
});

test.skipIf(!sqlite)("frozen seven-column projection including catalog mirrors", () =>
  assertFrozenSourceEvidence([
    {
      unique: admitted,
      mirrors,
      sha: "753f33092c00513b51b36e878c36d21965967660a9414f2e53f6db4255312d17",
      allSha: "1fed1c5e95dfac2d6b18718eb21a7d99c7c2428cab3d1e6e428fba92f3ed4030",
    },
  ]),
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
