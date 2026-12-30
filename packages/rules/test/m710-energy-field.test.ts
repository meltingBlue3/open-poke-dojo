import { expect, test } from "vitest";
import {
  Energy,
  queryEffectiveEnergyUnits,
  queryEffectiveAbilities,
  queryEffectiveMaxHP,
  queryEffectiveRetreat,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, identity, slot } from "./duel.js";
import {
  G,
  attach,
  cardIndex,
  check,
  dummy,
  hit,
  pass,
  play,
  source,
  testGame,
} from "./m71-fixture.js";
import { equip, evolve, field, item, opening, prize, promote } from "./m710-fixture.js";

const light = source("GC-001397"),
  therapy = source("GC-001449");
const beach = source("GC-001469"),
  mountain = source("GC-001539"),
  rock = source("GC-001624");
const tower = source("GC-001592"),
  watch = source("GC-001704");
const mute: CardDefinition = {
  ...identity("mute energy"),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  stadiumRule: "suppress_energy",
  effect: [],
};
const all = Object.values(Energy).filter((x) => x !== Energy.Colorless),
  one = [Energy.Colorless];
const units = (...expected: number[][]) =>
  check((s, g) => {
    expect(queryEffectiveEnergyUnits(rulesPosition(s, g.scripts), s.players.A.active!)).toEqual(
      expected,
    );
  });

test.each([light, therapy])(
  "Luminous counts a second %s on this host only and revives after Hammer",
  (second) => {
    const hammer = source("GC-001738");
    testGame(
      [dummy, light, second],
      [
        attach(light),
        units(all),
        check((_, g) => {
          const a = { kind: "attach", card: g.hand(cardIndex(g, second)), target: 0 } as const;
          expect(g.actions()).not.toContainEqual(a);
          expect(g.rejected(a)).toBe("rejected");
        }),
        ...opening,
        attach(second),
        units(one, one),
        pass,
        play(hammer),
        { promptDecide: ["B", (p) => ({ kind: "select_cards", cards: [String(p.options[1])] })] },
        units(all),
      ],
      { B: [dummy, hammer] },
    );
  },
);

test("Luminous recognizes a Pokémon currently attached as Special Energy", () => {
  const battery = basic("battery", {
    basic: false,
    stage: "stage1",
    evolvesFrom: "cell",
    asAttachment: "special_energy",
    energyProfile: { units: [[Energy.Lightning], [Energy.Lightning]] },
  });
  testGame(
    [dummy, light, battery],
    [
      attach(light),
      units(all),
      { handAct: (h, g) => ({ kind: "role", card: h(cardIndex(g, battery)), target: 0 }) },
      units(one, [Energy.Lightning], [Energy.Lightning]),
    ],
  );
});
test("a basic Energy and a benched special Energy do not downgrade Luminous", () => {
  testGame(
    [dummy, dummy, light, G, therapy, mute, beach],
    [
      attach(light),
      ...opening,
      attach(therapy, 1),
      units(all),
      ...opening,
      attach(G),
      units(all, [Energy.Grass]),
      field(mute),
      units(one, [Energy.Grass]),
      ...opening,
      field(beach),
      units(all, [Energy.Grass]),
    ],
    { bench: { A: [1] } },
  );
});
test.each(["sleep", "paralysis", "confusion"] as const)(
  "Therapy cures and continuously prevents %s alone",
  (kind) => {
    const status = item(
      kind,
      { kind: "condition", side: "self", spec: { kind: "poison" } },
      { kind: "condition", side: "self", spec: { kind: "burn" } },
      { kind: "condition", side: "self", spec: { kind } },
    );
    const verify = (protectedNow: boolean) =>
      check((s) => {
        const c = s.players.A.active!.conditions;
        expect(c.exclusive?.kind).toBe(protectedNow ? undefined : kind);
        expect(c.poison).not.toBeNull();
        expect(c.burn).not.toBeNull();
      });
    testGame(
      [dummy, therapy, status, status],
      [
        play(status),
        verify(false),
        attach(therapy),
        units(one),
        verify(true),
        play(status),
        verify(true),
      ],
    );
  },
);
test("removing special Energy suppression immediately cures a newly acquired condition", () => {
  const dizzy = item("dizzy", { kind: "condition", side: "self", spec: { kind: "confusion" } });
  testGame(
    [dummy, therapy, beach, dizzy],
    [
      attach(therapy),
      pass,
      field(mute),
      pass,
      play(dizzy),
      check((s) => expect(s.players.A.active!.conditions.exclusive?.kind).toBe("confusion")),
      field(beach),
      check((s) => expect(s.players.A.active!.conditions.exclusive).toBeNull()),
    ],
    { B: [dummy, mute] },
  );
});

const base = basic("seed", { retreat: 2 });
const first = basic("sprout", {
  basic: false,
  stage: "stage1",
  evolvesFrom: base.name,
  retreat: 2,
});
const second = basic("tree", {
  basic: false,
  stage: "stage2",
  evolvesFrom: first.name,
  retreat: 2,
});
const costs = (...amounts: number[]) =>
  check((s, g) => {
    const pos = rulesPosition(s, g.scripts),
      { A, B } = s.players;
    expect([A.active!, B.active!, ...A.bench].map((h) => queryEffectiveRetreat(pos, h))).toEqual(
      amounts,
    );
  });

test("Gemstone affects just the two actives, stacks, and loses both increases under Tower", () => {
  testGame(
    [base, dummy, rock, rock, beach, tower],
    [
      equip(rock, 1),
      costs(2, 1, 1),
      equip(rock),
      costs(3, 2, 1),
      field(beach),
      costs(2, 1, 0),
      pass,
      equip(rock),
      costs(3, 2, 0),
      pass,
      field(tower),
      costs(2, 1, 1),
    ],
    { B: [dummy, rock], bench: { A: [1] } },
  );
});
test("Beach affects both Basics, not evolutions, cannot replace itself and ends on replacement", () => {
  testGame(
    [base, beach, first, mountain],
    [
      field(beach),
      costs(1, 0),
      pass,
      check((_, g) => {
        const a = { kind: "stadium", card: g.hand(cardIndex(g, beach)) } as const;
        expect(g.actions()).not.toContainEqual(a);
        expect(g.rejected(a)).toBe("rejected");
      }),
      pass,
      evolve(first),
      costs(2, 0),
      field(mountain),
      costs(2, 1),
    ],
    { B: [dummy, beach] },
  );
});
const hp = (n: number) =>
  check((s, g) => {
    expect(queryEffectiveMaxHP(rulesPosition(s, g.scripts), s.players.A.active!)).toBe(n);
  });
test("Mountain affects either player's Stage 2 immediately and restores HP when replaced", () => {
  testGame(
    [base, first, second, beach],
    [
      ...opening,
      evolve(first),
      hp(100),
      pass,
      field(mountain),
      hp(100),
      pass,
      evolve(second),
      hp(70),
      field(beach),
      hp(100),
    ],
    { B: [dummy, mountain] },
  );
});
test("Mountain KO precedes the next action and settles the prize and promotion", () => {
  const hitter = basic("hitter", {
    attacks: [{ id: "crush", name: "crush", cost: [], damage: 70 }],
  });
  const g = testGame(
    [base, first, second, dummy, mountain],
    [
      ...opening,
      evolve(first),
      ...opening,
      evolve(second),
      pass,
      hit("crush"),
      hp(100),
      field(mountain),
      check((s, g) => {
        expect(s.players.A.active).toBeNull();
        expect(g.actions()).toEqual([]);
        expect(g.prompt("B").seat).toBe("B");
      }),
      prize("B"),
      promote("A"),
      hp(600),
    ],
    { B: [hitter], bench: { A: [3] } },
  );
  expect(g.s.current).toBe("A");
  expect(g.s.players.A.discard).toEqual(expect.arrayContaining(["A:0", "A:1", "A:2"]));
});

test("Watchtower can suppress the wielder's Ability without suppressing Cynthia's Tool", () => {
  const c = basic("竹兰的伙伴", {
    attribute: Energy.Colorless,
    abilities: [slot("std.cover-protection")],
  });
  const weight = source("GC-001686");
  const abilities = (n: number) =>
    check((s, g) => {
      expect(
        queryEffectiveAbilities(rulesPosition(s, g.scripts), s.players.A.active!),
      ).toHaveLength(n);
    });
  testGame(
    [c, weight, watch, tower, beach],
    [
      equip(weight),
      hp(170),
      abilities(1),
      field(watch),
      hp(170),
      abilities(0),
      ...opening,
      field(tower),
      hp(100),
      abilities(1),
      ...opening,
      field(beach),
      hp(170),
    ],
  );
  testGame([basic("伙伴竹兰的"), weight], [equip(weight), hp(100)]);
});
test("suppressing the HP Tool causes a checkpoint knockout on the opponent's turn", () => {
  const weight = source("GC-001686"),
    hitter = basic("hitter", { attacks: [{ id: "slam", name: "slam", cost: [], damage: 100 }] });
  const g = testGame(
    [basic("竹兰的甲"), weight, dummy],
    [
      equip(weight),
      pass,
      hit("slam"),
      hp(170),
      pass,
      field(tower),
      prize("B"),
      promote("A"),
      hp(600),
    ],
    { B: [hitter, tower], bench: { A: [2] } },
  );
  expect(g.s.players.A.discard).toContain("A:1");
});
