import { scriptId } from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, order, slot } from "./duel.js";
import {
  attach,
  check,
  dummy,
  G,
  hit,
  host,
  notPlayable,
  pass,
  pick,
  play,
  source,
  testGame,
} from "./m71-fixture.js";
import { evolve, field, item, opening, pad, prize, promote } from "./m710-fixture.js";
import { battery, bench, rivalTarget, second } from "./m714-fixture.js";

const hall = source("Y1489"),
  lance = source("Y1626"),
  carmine = source("Y1440"),
  ordinary = source("Y485");
test("opening exceptions are local and both spend the Supporter allowance", () => {
  const g = testGame([dummy, carmine, ordinary], [notPlayable(ordinary), play(carmine)]);
  expect(g.s.players.A.hand).toHaveLength(5);
  expect(g.s.players.A.supporterUsed).toBe(true);
  const rocket = source("P0023");
  const l = testGame(
    [...pad([dummy, lance, carmine, ordinary], 14), rocket, rocket, rocket, dummy],
    [
      notPlayable(ordinary),
      play(lance),
      check((_, g) => expect(g.prompt("A").options).toHaveLength(3)),
      pick(3),
      notPlayable(carmine),
    ],
    { tape: [order(43)] },
  );
  expect(l.s.players.A.supporterUsed).toBe(true);
});
test("Festival Grounds cures immediately and loses immunity after the final energy leaves", () => {
  const poison = { kind: "condition", side: "self", spec: { kind: "poison" } } as const;
  const infect = item("infect", poison),
    strip = item(
      "strip",
      { kind: "discard_attached_energy", target: "active", count: "all" },
      poison,
    );
  const g = testGame(
    [dummy, hall, infect, infect, G, strip],
    [
      field(hall),
      play(infect),
      check((s) => expect(s.players.A.active!.conditions.poison).not.toBeNull()),
      attach(G),
      play(infect),
      check((s) => expect(s.players.A.active!.conditions.poison).toBeNull()),
      play(strip),
    ],
  );
  expect(g.s.players.A.active!.conditions.poison).not.toBeNull();
});
const fish = source("P118.17427"),
  apple = source("P840.17400"),
  dip = source("P1011.17401"),
  grookey = source("P810.17397"),
  drum = source("P811.17398");
test("Friends circle resumes after KO and promotion; Boom Boom Groove searches once", () => {
  const use = { kind: "ability", slot: "F0128", target: 1 } as const;
  const g = testGame(
    [apple, grookey, drum, dip, hall, G],
    [
      ...opening,
      evolve(drum, 1),
      { rejected: [use, "rejected"] },
      evolve(dip),
      { act: use },
      pick(),
      { rejected: [use, "rejected"] },
      field(hall),
      attach(G),
      hit("E0027"),
      prize("A"),
      promote("B"),
      second,
    ],
    { B: [basic("fragile", { hp: 20 }), dummy], bench: { A: [1], B: [1] }, tape: [order(44)] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(2);
});
test("suppressed Festival Lead cannot enable the drum or a second strike", () => {
  const suppress = basic("mute lead", { abilities: [slot("test.mute-lead")] });
  const g = testGame(
    [fish, grookey, drum, hall, battery],
    [
      ...opening,
      evolve(drum, 1),
      field(hall),
      { rejected: [{ kind: "ability", slot: "F0128", target: 1 }, "rejected"] },
      attach(battery),
      hit("E0328"),
    ],
    {
      B: [suppress],
      bench: { A: [1] },
      scripts: [
        {
          id: "test.mute-lead",
          onQuerySuppression: ({ slot }) => scriptId(slot.script) === "festival",
        },
      ],
      tape: [false],
    },
  );
  expect(g.s.current).toBe("B");
});
test("Whirlpool flips independently and discards a selected opposing Energy on heads", () => {
  const g = testGame(
    [fish, hall, battery],
    [pass, attach(G), pass, field(hall), attach(battery), hit("E0328"), pick(), second],
    { B: [dummy, G], tape: [true, false] },
  );
  expect(g.s.players.B.active!.attachments).toHaveLength(0);
  expect(g.s.players.B.active!.damageCounters).toBe(2);
});
test("Swirlix places both counters on one chosen target per strike", () => {
  const g = testGame(
    [source("P684.17462"), hall, battery],
    [field(hall), attach(battery), hit("E0361"), host(1), second, host()],
    { B: [dummy, dummy], bench: { B: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(2);
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(2);
});
test("Seaking draws two twice", () => {
  const king = source("P119.19205");
  const g = testGame(
    [fish, king, hall, G],
    [...opening, evolve(king), field(hall), attach(G), hit("E1020"), second],
  );
  expect(g.s.players.A.deck).toHaveLength(41);
});
test("Jasmine excludes immediate recoil and covers a later bench for one opposing turn", () => {
  const jasmine = source("Y1543"),
    user = basic("recoil", {
      attacks: [{ id: "r", name: "r", damage: 10, cost: [], recoil: { user: 40 } }],
    }),
    attacker = basic("spread", {
      attacks: [
        {
          id: "spread",
          name: "spread",
          damage: 50,
          cost: [],
          targets: { zone: "any_opponent", count: 2 },
        },
      ],
    });
  const g = testGame(
    [user, jasmine, dummy],
    [...opening, play(jasmine), bench(dummy), hit("r"), hit("spread"), rivalTarget, rivalTarget],
    { B: [attacker] },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(6);
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(2);
  expect(g.s.modifiers).toHaveLength(0);
});
