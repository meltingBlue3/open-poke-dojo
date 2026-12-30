import {
  Energy,
  MODIFIER_KINDS,
  queryEffectiveWeakness,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { rulesPosition } from "../src/index.js";
import { basic, identity } from "./duel.js";
import * as f from "./m71-fixture.js";
import { evolve, item, opening, paired } from "./m710-fixture.js";

function pokemon(gid: string) {
  const d = f.source(gid);
  if (d.category !== "pokemon") throw Error("expected Pokemon");
  return d;
}

const hydra = pokemon("GC-001606");
const spider = pokemon("GC-001602");
const bliss = pokemon("GC-001562");
const rabbit = pokemon("GC-001600");
const serpent = pokemon("GC-001676");
const units = Object.values(Energy);
const charge: CardDefinition = {
  ...identity("test four-unit Energy"),
  category: "energy",
  basic: false,
  energyProfile: { units: [units, units, units, units] },
};
const drawItem = item("test item", { kind: "draw_cards", count: 1 });
const supporter: CardDefinition = {
  ...identity("test supporter"),
  category: "trainer",
  subtype: "supporter",
  requires: "none",
  effect: [{ kind: "draw_cards", count: 1 }],
};
const ready = (c: typeof hydra, slot: number) => [f.attach(charge), f.hit(c.attacks[slot]!.id)];
function lineage(ids: string[], target = 0) {
  const chain = ids.map(pokemon);
  const steps = chain.slice(1).flatMap((d) => [...opening, evolve(d, target)]);
  return { chain, steps };
}

const H = lineage(["GC-001064", "GC-001067", "GC-001606"]);
const E = lineage(["GC-000996", "GC-001602"]);
const C = lineage(["GC-001248", "GC-001249", "GC-001600"]);
const T = lineage(["GC-000607", "GC-001676"]);

test("Hydreigon mills exactly the top three opponent cards, not its own", () => {
  let top: string[] = [];
  const g = f.testGame(
    [...H.chain, charge],
    [
      ...H.steps,
      f.check((s) => {
        top = s.players.B.deck.slice(0, 3);
      }),
      ...ready(hydra, 0),
    ],
  );
  expect(g.s.players.B.discard).toEqual(top);
  expect(g.s.players.A.discard).toEqual([]);
  expect(g.s.players.B.active!.damageCounters).toBe(20);
});

test.each(["zero", "one", "two", "tera"])(
  "Hydreigon selects up to two available bench targets: %s",
  (mode) => {
    const weak = basic("bench weak", {
      hp: 600,
      weakness: { attribute: Energy.Darkness, factor: 2 },
    });
    const protectedTera = basic("tera", { hp: 600, ruleTags: ["ex", "tera"] });
    const bench =
      mode === "zero"
        ? []
        : mode === "one"
          ? [weak]
          : [weak, mode === "tera" ? protectedTera : f.dummy];
    const g = f.testGame(
      [...H.chain, charge],
      [...H.steps, ...ready(hydra, 1), ...bench.map(() => f.host())],
      { B: [f.dummy, ...bench], bench: { B: bench.map((_, i) => i + 1) } },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(13);
    expect(g.s.players.B.bench.map((h) => h.damageCounters)).toEqual(
      bench.map((d) => (d === protectedTera ? 0 : 13)),
    );
  },
);

test.each([[], ["ex"], ["V"], ["VMAX"], ["VSTAR"], ["V-UNION"], ["EX"]] as const)(
  "Galvantula trait %j bonus is exact",
  (...tags) => {
    const trait = tags[0] ? [tags[0]] : [];
    const foe = basic("trait probe", { hp: 600, ruleTags: trait });
    const g = f.testGame([...E.chain, charge], [...E.steps, ...ready(spider, 0)], { B: [foe] });
    expect(g.s.players.B.active!.damageCounters).toBe(!trait.length || trait[0] === "EX" ? 11 : 22);
  },
);

test("Galvantula discards ALL attached Energy (whole special card) and locks ONLY the next opponent turn's Items", () => {
  const g = f.testGame(
    [...E.chain, charge, f.G],
    [
      f.attach(f.G),
      ...E.steps,
      ...ready(spider, 1),
      f.notPlayable(drawItem),
      f.check((s, game) => {
        expect(s.players.A.active!.attachments).toEqual([]);
        expect(s.players.A.discard).toContain("A:2");
        expect(s.players.A.discard).toContain("A:3");
        expect(game.actions()).toContainEqual({
          kind: "trainer",
          cards: [game.hand(f.cardIndex(game, supporter))],
        });
      }),
      f.play(supporter),
      f.pass,
      f.pass,
      f.play(drawItem),
    ],
    { B: [f.dummy, drawItem, supporter] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(18);
});

test.each([0, 1])(
  "Blissey transports one BASIC Energy with entity quota, optional draw to six: %i",
  (draw) => {
    const base = pokemon("GC-000487");
    const ability = { kind: "ability" as const, target: 0, slot: bliss.abilities[0]!.id };
    const g = f.testGame(
      [base, f.dummy, bliss, charge, f.G, f.special],
      [
        f.attach(f.G, 1),
        ...opening,
        evolve(bliss),
        f.attach(charge),
        { act: ability },
        f.prompt((p) => {
          expect(p.min).toBe(1);
          expect(p.options).toHaveLength(1);
          return { kind: "select_cards", cards: p.options.map(String) };
        }),
        f.host(),
        f.check((s, game) => {
          expect(s.players.A.active!.attachments).toHaveLength(2);
          expect(s.players.A.bench[0]!.attachments).toHaveLength(0);
          expect(game.actions()).not.toContainEqual(ability);
          expect(game.rejected(ability)).toBe("rejected");
        }),
        f.hit(bliss.attacks[0]!.id),
        f.opt(draw),
        f.pass,
        f.check((s, game) => {
          expect(game.actions()).toContainEqual(ability);
          expect(s.players.B.active!.damageCounters).toBe(18);
          if (draw) expect(s.players.A.hand.length).toBe(7);
        }),
      ],
      { bench: { A: [1] } },
    );
    expect(g.s.players.A.active!.attachments).toHaveLength(2);
  },
);

test("Blissey activation cannot be used with only special Energy, or with no other Pokemon", () => {
  const base = pokemon("GC-000487");
  for (const bench of [false, true]) {
    f.testGame(
      bench ? [base, f.dummy, bliss, charge] : [base, bliss, f.G],
      [
        ...opening,
        evolve(bliss),
        f.attach(bench ? charge : f.G),
        f.check((_, g) => expect(g.actions().some((a) => a.kind === "ability")).toBe(false)),
      ],
      { bench: { A: bench ? [1] : [] } },
    );
  }
});

test("Cinderace locks only its first slot next own turn, then unlocks", () => {
  const foe = basic("large target", { hp: 800 });
  f.testGame(
    [...C.chain, charge],
    [
      ...C.steps,
      ...ready(rabbit, 0),
      f.pass,
      f.check((_, g) => {
        expect(g.actions()).not.toContainEqual({ kind: "attack", attack: rabbit.attacks[0]!.id });
        expect(g.actions()).toContainEqual({ kind: "attack", attack: rabbit.attacks[1]!.id });
      }),
      f.pass,
      f.pass,
      f.hit(rabbit.attacks[0]!.id),
    ],
    { B: [foe] },
  );
});

test.each([0, 1, 2])(
  "Cinderace 180 select one any opponent slot %i; bench ignores weakness & Tera prevents",
  (target) => {
    const fireWeak = basic("fire weak", {
      hp: 600,
      weakness: { attribute: Energy.Fire, factor: 2 },
    });
    const tera = basic("tera fire weak", {
      ...fireWeak,
      name: "another",
      gameplayId: identity("another").gameplayId,
      definitionId: identity("another").definitionId,
      ruleTags: ["tera", "ex"],
    });
    const g = f.testGame([...C.chain, charge], [...C.steps, ...ready(rabbit, 1), f.host(target)], {
      B: [fireWeak, fireWeak, tera],
      bench: { B: [1, 2] },
    });
    expect([g.s.players.B.active!, ...g.s.players.B.bench].map((e) => e.damageCounters)).toEqual(
      target === 0 ? [36, 0, 0] : target === 1 ? [0, 18, 0] : [0, 0, 0],
    );
  },
);

test.each([0, 1, 2, 3])(
  "Dudunsparce counts all opponent ex, never V / uppercase EX; count=%i",
  (n) => {
    const foe = Array.from({ length: 3 }, (_, i) =>
      basic("rival" + i, {
        hp: 600,
        ruleTags: i < n ? ["ex"] : i % 2 ? ["EX"] : ["V"],
      }),
    );
    const g = f.testGame([...T.chain, charge], [...T.steps, ...ready(serpent, 0)], {
      B: foe,
      bench: { B: [1, 2] },
    });
    expect(g.s.players.B.active!.damageCounters).toBe(n * 6);
  },
);

test("Dudunsparce pierces defending attack effects while retaining normal Weakness", () => {
  const foe = basic("wall", {
    hp: 700,
    protections: { preventAttackDamage: true },
    weakness: { attribute: Energy.Colorless, factor: 2 },
  });
  const g = f.testGame([...T.chain, charge], [...T.steps, ...ready(serpent, 1)], { B: [foe] });
  expect(g.s.players.B.active!.damageCounters).toBe(30);
});

// Paired private deals exercise live/cold/replayed observer parity on the actual optional attack.
// Declining causes no public reveals, despite the initial hand identities differing.
test("Blissey's declined draw does not reveal either hand", () => {
  const base = pokemon("GC-000487");
  paired((swap) => ({
    A: [base, bliss, charge, f.G, f.L, ...(swap ? [f.L, f.G] : [f.G, f.L])],
    steps: [...opening, evolve(bliss), ...ready(bliss, 0), f.opt(0)],
  }));
});

// Disprove the static substitute: permanently removing weakness changes turns before
// any attack and after the intended deadline. The supported timed modifiers cannot
// store an override at all (including for a copied attack).
test("Archaludon RFC: static weakness suppression starts before attack and outlasts next opponent turn", () => {
  expect(MODIFIER_KINDS).toContain("remove_weakness");
  expect(MODIFIER_KINDS).not.toContain("override_weakness");
  const weakness = { attribute: Energy.Fire, factor: 2 };
  const normal = basic("normal weakness", { weakness, hp: 700 });
  const staticProbe = basic("static substitute", {
    weakness,
    hp: 700,
    staticModifiers: [{ kind: "remove_weakness", scope: "self" }],
  });
  for (const d of [normal, staticProbe]) {
    const expected = d === normal ? weakness : null;
    const verify = f.check((s, g) => {
      expect(queryEffectiveWeakness(rulesPosition(s, g.scripts), s.players.A.active!)).toEqual(
        expected,
      );
    });
    f.testGame([d], [verify, f.hit("hit"), verify, f.pass, f.pass, f.pass, verify]);
  }
});
