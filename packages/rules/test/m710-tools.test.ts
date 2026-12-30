import { expect, test } from "vitest";
import {
  Energy,
  pokemon,
  queryEffectiveAttackCost,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, order } from "./duel.js";
import {
  G,
  L,
  attach,
  cardIndex,
  check,
  dummy,
  hit,
  host,
  pass,
  pick,
  prompt,
  source,
  special,
  testGame,
} from "./m71-fixture.js";
import { equip, field, pad, paired, prize, promote, secret } from "./m710-fixture.js";

const band = source("GC-001805"),
  vest = source("GC-001388"),
  tower = source("GC-001592");
const turbo = source("GC-001462"),
  gain = source("GC-001877"),
  hq = source("GC-001505");
const fighter = basic("fighter", { attribute: Energy.Fighting });
const attacker = basic("wave", {
  attacks: [
    { id: "wave", name: "wave", damage: 50, cost: [], targets: { benchDamage: 50, all: true } },
  ],
});
test.each([false, true])("Band adds 10 to active damage only, Tower=%s", (muted) => {
  const g = testGame(
    [attacker, band, tower],
    [equip(band), ...(muted ? [field(tower)] : []), hit("wave")],
    { B: [dummy, dummy], bench: { B: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(muted ? 5 : 6);
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(5);
});
test.each([false, true])(
  "Rock Chestplate applies to Fighting hosts on either slot, Tower=%s",
  (muted) => {
    const g = testGame(
      [fighter, fighter, dummy, vest, vest, vest, tower],
      [
        equip(vest),
        equip(vest, 1),
        equip(vest, 2),
        ...(muted ? [field(tower)] : []),
        pass,
        hit("wave"),
      ],
      { B: [attacker], bench: { A: [1, 2] } },
    );
    const { active, bench } = g.s.players.A;
    expect([active!, ...bench].map((h) => h.damageCounters)).toEqual(muted ? [5, 5, 5] : [2, 2, 5]);
  },
);
test("Rock Chestplate never reduces one's own recoil", () => {
  const user = basic("recoil", {
    attribute: Energy.Fighting,
    attacks: [{ id: "self", name: "self", cost: [], damage: 10, recoil: { user: 40 } }],
  });
  const g = testGame([user, vest], [equip(vest), hit("self")]);
  expect(g.s.players.A.active!.damageCounters).toBe(4);
});

const weak = basic("early loss", { hp: 10 });
const costs = (...expected: number[][]) =>
  check((s, g) => {
    const pos = rulesPosition(s, g.scripts),
      user = s.players.A.active!;
    expect(pokemon(pos, user).attacks.map((m) => queryEffectiveAttackCost(pos, user, m))).toEqual(
      expected,
    );
  });
const loss = [pass, hit("hit"), prize("B"), promote("A")];
const user = basic("attacker", {
  attacks: [
    {
      id: "swing",
      name: "swing",
      damage: 10,
      cost: [Energy.Grass, Energy.Colorless, Energy.Colorless],
    },
    { id: "grass", name: "grass", damage: 10, cost: [Energy.Grass] },
  ],
});
test("Counter Gain removes a single colorless cost only when behind, including a surcharge", () => {
  testGame([user, gain], [equip(gain), costs([1, 11, 11], [1])]);
  testGame(
    [weak, user, gain, hq, tower, G],
    [
      equip(gain, 1),
      ...loss,
      costs([1, 11], [1]),
      field(hq),
      costs([1, 11, 11], [1]),
      pass,
      pass,
      field(tower),
      costs([1, 11, 11], [1]),
      attach(G),
      hit("grass"),
    ],
    { bench: { A: [1] } },
  );
});
test("Tower turns off the actual Counter Gain discount", () => {
  testGame(
    [weak, user, gain, tower],
    [...loss, equip(gain), costs([1, 11], [1]), field(tower), costs([1, 11, 11], [1])],
    { bench: { A: [1] } },
  );
});

test.each([band, vest, gain, source("GC-001686"), source("GC-001624"), turbo])(
  "an occupied slot rejects $name even when suppressed",
  (tool: CardDefinition) => {
    testGame(
      [dummy, band, tool, tower],
      [
        equip(band),
        field(tower),
        check((_, g) => {
          const a = { kind: "tool", card: g.hand(cardIndex(g, tool)), target: 0 } as const;
          expect(g.actions()).not.toContainEqual(a);
          expect(g.rejected(a)).toBe("rejected");
        }),
      ],
    );
  },
);

const attack = "Y1320.turbo";
const blocked = check((_, g) => {
  expect(g.actions()).not.toContainEqual({ kind: "attack", attack });
  expect(g.rejected({ kind: "attack", attack })).toBe("rejected");
});
test.each([0, 1])("Turbo can split its two basic Energy, second target=%s", (target) => {
  const g = paired((swap) => ({
    A: [...pad([dummy, dummy, dummy, turbo, G, L], 14), G, L, special, ...secret(swap)],
    bench: { A: [1, 2] },
    tape: [order(44)],
    steps: [
      equip(turbo),
      blocked,
      attach(G),
      hit(attack),
      prompt((p) => {
        expect(p).toMatchObject({ zone: "deck", min: 0, max: 2 });
        expect(p.options).toHaveLength(45);
        return { kind: "select_cards", cards: p.options.slice(0, 2).map(String) };
      }),
      prompt((p) => {
        expect(p.options).toHaveLength(2);
        return { kind: "select_target", target: String(p.options[0]) };
      }),
      host(target),
    ],
  }));
  const { active, bench, discard } = g.s.players.A;
  expect(active!.attachments.map((a) => a.card)).toEqual(["A:4"]);
  expect(bench.map((h) => h.attachments.length)).toEqual(target ? [1, 1] : [2, 0]);
  expect(discard).toContain("A:3");
  expect(g.s.current).toBe("B");
});
test("Turbo may attach just one of several available basic Energy", () => {
  const g = testGame(
    [dummy, turbo, dummy, G],
    [equip(turbo), attach(G), hit(attack), pick(), host()],
    {
      bench: { A: [2] },
      tape: [order(45)],
    },
  );
  expect(g.s.players.A.bench[0]!.attachments.map((a) => a.card)).toEqual(["A:14"]);
  expect(g.s.players.A.discard).toContain("A:1");
});
test.each([false, true])("Turbo resolves with zero cards, bench available=%s", (bench) => {
  const g = testGame([dummy, turbo, dummy, G], [equip(turbo), attach(G), hit(attack), pick(0)], {
    bench: { A: bench ? [2] : [] },
    tape: [order(46)],
  });
  expect(g.s.players.A.discard).toContain("A:1");
  expect(g.s.current).toBe("B");
});
test("Tower prevents the granted attack and the end-turn discard until replaced", () => {
  const beach = source("GC-001469");
  const g = testGame(
    [dummy, turbo, G, tower, beach],
    [
      equip(turbo),
      attach(G),
      field(tower),
      blocked,
      pass,
      check((s) => expect(s.players.A.active!.attachments).toHaveLength(2)),
      pass,
      field(beach),
      check((_, g) => expect(g.actions()).toContainEqual({ kind: "attack", attack })),
      pass,
    ],
  );
  expect(g.s.players.A.discard).toContain("A:1");
});
