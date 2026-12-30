import { expect, test } from "vitest";
import type { CardDefinition, CardScript } from "@open-poke-dojo/engine";
import { basic, identity, slot } from "./duel.js";
import {
  attach,
  check,
  dummy,
  G,
  hit,
  host,
  pass,
  pick,
  play,
  opt,
  source,
  testGame,
} from "./m71-fixture.js";
import { evolve, item, opening, prize, promote } from "./m710-fixture.js";
import { battery, retreat, rivalTarget } from "./m714-fixture.js";

const ghost = source("GC-000244"),
  haunter = source("GC-000273"),
  gengar = source("GC-001545");
const build = [...opening, evolve(haunter), ...opening, evolve(gengar)];
const protectedEnergy: CardDefinition = {
  ...identity("guard"),
  category: "energy",
  basic: false,
  energyProfile: { units: [[5]], protectAbilities: true },
};
test.each(["normal", "suppressed", "protected"])(
  "two real Gengar observe opposing hand energy (%s)",
  (mode) => {
    const target = basic("host", { abilities: mode === "suppressed" ? [slot("gas")] : [] }),
      energy = mode === "protected" ? protectedEnergy : G;
    const g = testGame(
      [ghost, ghost, haunter, haunter, gengar, gengar],
      [
        ...opening,
        evolve(haunter),
        evolve(haunter, 1),
        ...opening,
        evolve(gengar),
        evolve(gengar, 1),
        pass,
        attach(energy),
      ],
      { bench: { A: [1] }, B: [target, energy] },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(mode === "normal" ? 4 : 0);
  },
);
test("Trick Step transfers without firing the curse; reattaching from discard is also silent", () => {
  const reattach: CardScript = {
    id: "test.recover-bench",
    effectExecute({ s, seat, ops, result }) {
      const p = s.players[seat],
        from = p.bench[0]!,
        card = from.attachments[0]!.card;
      ops.board.detach({ seat, id: from.id }, card);
      ops.flow.complete(result(ops.board.attach({ seat, id: p.active!.id }, card, "discard")));
    },
  };
  const recover = item("recover", { kind: "behavior", id: reattach.id });
  const g = testGame(
    [ghost, haunter, gengar, battery],
    [
      ...build,
      attach(battery),
      pass,
      attach(G),
      pass,
      hit("E3563"),
      opt(1),
      pick(),
      host(),
      check((s) => expect(s.players.B.bench[0]!.attachments).toHaveLength(1)),
      play(recover),
    ],
    { B: [dummy, dummy, G, recover], bench: { B: [1] }, scripts: [reattach] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(18);
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(0);
  expect(g.s.players.B.active!.attachments).toHaveLength(1);
});
const valiant = source("GC-001492"),
  moth = source("GC-000430"),
  fire = source("GC-001785"),
  free = basic("free", { retreat: 0 });
const swap = { kind: "switch_active", side: "self", target: "active" } as const;
const switcher = item("switch", swap);
test("Tachyon Bits may follow retreat only once per entity even on reentry", () => {
  const g = testGame(
    [free, valiant, switcher, switcher],
    [
      retreat,
      opt(1),
      { decide: ["A", { kind: "allocate_counters", allocations: [0, 2] }] },
      play(switcher),
      host(),
      play(switcher),
      host(),
    ],
    { B: [dummy, dummy], bench: { A: [1], B: [1] } },
  );
  expect(g.s.next.type).toBe("action");
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(2);
});
test("Thermal Reactor waits for Supporter disposal, gathers only Fire to its original entity even back on bench", () => {
  const supporter: CardDefinition = {
    ...identity("switch twice"),
    category: "trainer",
    requires: "none",
    effect: [swap, swap, { kind: "draw_cards", count: 1 }],
    subtype: "supporter",
  };
  const g = testGame(
    [free, moth, dummy, fire, fire, G, supporter],
    [
      attach(fire),
      ...opening,
      attach(fire, 2),
      ...opening,
      attach(G),
      play(supporter),
      host(),
      host(),
      check((s) => expect(s.players.A.discard).toHaveLength(1)),
      opt(1),
      check((_, g) => expect(g.prompt("A").options).toHaveLength(2)),
      pick(2),
    ],
    { bench: { A: [1, 2] } },
  );
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(2);
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
});
test("Moth can gather on retreat and cannot repeat Heat Ray next turn", () => {
  const g = testGame(
    [free, moth, battery],
    [
      attach(battery),
      retreat,
      opt(1),
      pick(),
      hit("E0378"),
      pass,
      { rejected: [{ kind: "attack", attack: "E0378" }, "rejected"] },
    ],
    { bench: { A: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(12);
});
test.each([valiant, moth])("$name ignores opposing turns and checkup promotions", (entrant) => {
  const gust = item("gust", { kind: "switch_active", side: "opponent", target: "bench" });
  const g = testGame([free, entrant, fire], [attach(fire), pass, play(gust), rivalTarget], {
    B: [dummy, gust],
    bench: { A: [1] },
  });
  expect(g.s.next.type).toBe("action");
  expect(g.s.players.A.entityAbilityUsed).toEqual([]);
  const poison = item("infect", { kind: "condition", side: "self", spec: { kind: "poison" } });
  const p = testGame(
    [basic("fragile", { hp: 10 }), entrant, poison, dummy, fire],
    [attach(fire, 2), play(poison), pass, prize("B"), promote("A")],
    { bench: { A: [1, 3] } },
  );
  expect(p.s.current).toBe("B");
  expect(p.s.players.A.entityAbilityUsed).toEqual([]);
});
test("own turn promotion opens Tachyon Bits after prize resolution", () => {
  const hurt = item(
    "self KO",
    { kind: "select_target", side: "self", zone: "active" },
    { kind: "place_counter", count: 1 },
  );
  const g = testGame(
    [basic("fragile", { hp: 10 }), valiant, hurt],
    [
      play(hurt),
      host(),
      prize("B"),
      promote("A"),
      opt(1),
      { decide: ["A", { kind: "allocate_counters", allocations: [2] }] },
    ],
    { bench: { A: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(2);
});
