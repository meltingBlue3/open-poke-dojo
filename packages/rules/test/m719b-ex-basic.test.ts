import { expect, test } from "vitest";
import { Energy, readMatch, top, type CardDefinition } from "@open-poke-dojo/engine";
import { basic, identity, observers, order } from "./duel.js";
import * as f from "./m71-fixture.js";
import { equip, field, item, prize, promote, evolve, opening } from "./m710-fixture.js";

const pokemon = (id: string) => {
  const c = f.source(id);
  if (c.category !== "pokemon") throw Error("expected Pokemon");
  return c;
};
const zacian = pokemon("GC-001674"),
  zekrom = pokemon("GC-001715"),
  reshiram = pokemon("GC-001550"),
  volcanion = pokemon("GC-001659"),
  absol = pokemon("GC-001382"),
  boulder = pokemon("GC-001512"),
  victini = pokemon("GC-001375"),
  tusk = pokemon("GC-001379"),
  tread = pokemon("GC-001383"),
  futureTread = pokemon("GC-001384");
const rainbow = Object.values(Energy);
const pack: CardDefinition = {
  ...identity("four unit test energy"),
  category: "energy",
  basic: false,
  energyProfile: { units: [rainbow, rainbow, rainbow, rainbow] },
};
const strike = (c: typeof zacian, i = 0) => f.hit(c.attacks[i]!.id);
const ready = (c: typeof zacian, i = 0) => [f.attach(pack), strike(c, i)];
const dummy = f.dummy;
const tera = basic("Tera bench", { hp: 600, ruleTags: ["tera"] });
const hard = basic("attacker", {
  hp: 600,
  attacks: [{ id: "hit", name: "hit", damage: 180, cost: [] }],
});

test.each(["empty", "normal", "tera"])("Hop's Zacian bench=%s", (mode) => {
  const bench = mode !== "empty";
  const g = f.testGame([zacian, pack], [...ready(zacian), ...(bench ? [f.host()] : [])], {
    B: [dummy, mode === "tera" ? tera : dummy],
    bench: { B: bench ? [1] : [] },
  });
  expect(g.s.players.B.active!.damageCounters).toBe(3);
  if (bench) expect(g.s.players.B.bench[0]!.damageCounters).toBe(mode === "tera" ? 0 : 3);
});

test("Hop's Zacian locks only the printed second move on the next own turn", () => {
  f.testGame(
    [zacian, pack],
    [
      ...ready(zacian, 1),
      f.pass,
      f.check((_, g) => {
        expect(g.actions()).toContainEqual({ kind: "attack", attack: zacian.attacks[0]!.id });
        expect(g.actions()).not.toContainEqual({ kind: "attack", attack: zacian.attacks[1]!.id });
      }),
      f.pass,
      f.pass,
      strike(zacian, 1),
    ],
  );
});

test.each([zekrom, reshiram])("rival prize bonus and recoil/discard: $name", (c) => {
  const weak = basic("sacrifice", { hp: 10 });
  const g = f.testGame(
    [weak, c, pack],
    [
      f.pass,
      f.hit("hit"),
      prize("B"),
      promote("A"),
      ...ready(c, 1),
      ...(c === reshiram
        ? [
            f.prompt((p) => {
              expect(p.requiredUnits).toBe(1);
              return { kind: "select_cards", cards: p.options.map(String) };
            }),
          ]
        : []),
    ],
    { B: [hard], bench: { A: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(18);
  expect(g.s.players.A.active!.damageCounters).toBe(c === zekrom ? 3 : 0);
  expect(g.s.players.A.active!.attachments).toHaveLength(c === zekrom ? 1 : 0);
});

test("Volcanion manual burn is active-only and entity quota; transfer is whole-card", () => {
  const ability = { kind: "ability", slot: volcanion.abilities[0]!.id, target: 0 } as const;
  const benchVolcanion = f.testGame([dummy, volcanion], [], { bench: { A: [1] } });
  expect(benchVolcanion.actions().some((a) => a.kind === "ability")).toBe(false);
  const g = f.testGame(
    [volcanion, dummy, pack],
    [
      { act: ability },
      f.check((s, game) => {
        expect(s.players.B.active!.conditions.burn).toBeTruthy();
        expect(game.actions()).not.toContainEqual(ability);
      }),
      ...ready(volcanion),
      f.pick(),
      f.host(),
    ],
    { bench: { A: [1] }, tape: [true] },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
  expect(g.s.players.B.active!.damageCounters).toBe(18);
});

test.each([0, 1])("Absol chooses and privately reorders either deck (%i)", (choice) => {
  const target = choice === 0 ? "A" : "B";
  let before: string[] = [];
  const g = f.testGame(
    [absol, pack],
    [
      ...ready(absol),
      f.opt(choice),
      f.prompt((p, game) => {
        before = game.s.players[target].deck.slice(0, 3);
        expect(p).toMatchObject({ kind: "choose_order", targetSeat: target, max: 3 });
        for (const o of observers.slice(1))
          expect(readMatch(game.s, o, game.scripts)).toMatchObject({ prompt: null });
        return { kind: "choose_order", order: [2, 0, 1] };
      }),
    ],
  );
  if (target === "A")
    expect(g.s.players.A.deck.slice(0, 3)).toEqual([before[2], before[0], before[1]]);
  else expect(g.s.players.B.deck.slice(0, 2)).toEqual([before[0], before[1]]);
});

test.each([3, 4])("Absol checks public rival hand count, %i cards", (n) => {
  const reduce = item("reduce hand", {
    kind: "move_hand",
    side: "opponent",
    destination: "discard",
    count: 6 - n,
  });
  const g = f.testGame(
    [absol, pack, reduce],
    [
      f.play(reduce),
      f.prompt(
        (p) => ({ kind: "select_cards", cards: p.options.slice(0, 6 - n).map(String) }),
        "B",
      ),
      f.check((s) => expect(s.players.B.hand).toHaveLength(n)),
      ...ready(absol, 1),
    ],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(n === 3 ? 22 : 10);
});

test("Iron Boulder retaliates only following opponent attack and discards units", () => {
  const g = f.testGame(
    [boulder, pack],
    [...ready(boulder), f.hit("hit"), strike(boulder, 1), f.pick()],
    { B: [dummy] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(34);
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
});

test.each([false, true])("Victini optional switch=%s", (switching) => {
  const g = f.testGame(
    [victini, pack, dummy],
    [...ready(victini), f.opt(Number(switching)), ...(switching ? [f.host()] : [])],
    { bench: { A: [2] } },
  );
  expect(top(g.s.players.A.active!)).toBe(switching ? "A:2" : "A:0");
});

test("Victini's second move disallows all attacks on the next own turn", () => {
  f.testGame(
    [victini, pack],
    [
      ...ready(victini, 1),
      f.pass,
      f.check((_, g) => expect(g.actions().some((a) => a.kind === "attack")).toBe(false)),
    ],
  );
});

test("Great Tusk discards the Stadium; recoil still damages itself", () => {
  const stadium: CardDefinition = {
    ...identity("dummy stadium"),
    category: "trainer",
    subtype: "stadium",
    requires: "none",
    effect: [],
  };
  const g = f.testGame(
    [tusk, pack, stadium],
    [
      field(stadium),
      ...ready(tusk),
      f.check((s) => expect(s.stadium).toBeNull()),
      f.pass,
      strike(tusk, 1),
    ],
  );
  expect(g.s.players.A.active!.damageCounters).toBe(5);
  expect(g.s.players.B.active!.damageCounters).toBe(29);
});

test.each([1, 2, 3])("Iron Treads triple damage clamps to %i rivals", (n) => {
  const g = f.testGame([tread, pack], [...ready(tread), ...order(n).map(() => f.host())], {
    B: [dummy, tera, dummy].slice(0, n),
    bench: { B: order(n).slice(1) },
  });
  expect(g.s.players.B.active!.damageCounters).toBe(3);
  expect(g.s.players.B.bench.map((h) => h.damageCounters)).toEqual(
    n === 1 ? [] : n === 2 ? [0] : [0, 3],
  );
});

test.each([false, true])("Iron Treads compulsory switch with bench=%s", (bench) => {
  const g = f.testGame([tread, pack, dummy], [...ready(tread, 1), ...(bench ? [f.host()] : [])], {
    bench: { A: bench ? [2] : [] },
  });
  expect(top(g.s.players.A.active!)).toBe(bench ? "A:2" : "A:0");
});

test.each(["no-tool", "decline", "discard"])("Future Iron Treads named tool: %s", (mode) => {
  const tool = f.source("GC-001498");
  const withTool = mode !== "no-tool";
  const g = f.testGame(
    [futureTread, pack, tool],
    [
      ...(withTool ? [equip(tool)] : []),
      ...ready(futureTread),
      ...(withTool
        ? [
            f.prompt((p) => {
              expect(p).toMatchObject({ zone: "attachment", min: 0, max: 1 });
              expect(p.options).toHaveLength(1);
              return {
                kind: "select_cards",
                cards: mode === "discard" ? p.options.map(String) : [],
              };
            }),
          ]
        : []),
      f.hit("hit"),
    ],
    { B: [hard] },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(mode === "discard" ? 3 : 18);
  expect(g.s.players.A.active!.attachments).toHaveLength(mode === "decline" ? 2 : 1);
  expect(g.s.players.B.active!.damageCounters).toBe(withTool ? 17 : 15);
});

const tea = pokemon("GC-001599"),
  hydra = pokemon("GC-001598"),
  palm = pokemon("GC-001608");
const evoAbility = (c: typeof hydra) =>
  ({ act: { kind: "ability", target: 0, slot: c.abilities[0]!.id } }) as const;
test("Sinistcha transfers discard grass only, counts two counters per basic grass", () => {
  const cost = f.pay(2);
  const g = f.testGame(
    [f.source("GC-000465"), tea, f.G, f.G, pack, cost],
    [f.play(cost), f.pick(2), ...opening, evolve(tea), f.attach(pack), strike(tea), f.host()],
    { tape: [order(47)] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(4);
  expect(g.s.players.A.discard).toHaveLength(1);
});
test("Sinistcha has no counter choice when discard grass pool is empty", () => {
  const g = f.testGame(
    [f.source("GC-000465"), tea, pack],
    [...opening, evolve(tea), f.attach(pack), strike(tea)],
  );
  expect(g.s.players.B.active!.damageCounters).toBe(0);
});
test("Hydrapple attaches and heals the same target; ordinary hand attachment remains", () => {
  const g = f.testGame(
    [f.source("GC-001277"), f.source("GC-000461"), hydra, pack, f.G, f.dummy],
    [
      f.pass,
      f.hit("hit"),
      evolve(f.source("GC-000461")),
      f.pass,
      f.hit("hit"),
      evolve(hydra),
      evoAbility(hydra),
      f.pick(),
      f.host(),
      f.check((_, g) => expect(g.actions()).not.toContainEqual(evoAbility(hydra).act)),
      f.attach(pack),
      strike(hydra),
    ],
    { bench: { A: [5] } },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(0);
  expect(g.s.players.B.active!.damageCounters).toBe(18);
});
test.each([true, false])(
  "Alolan Exeggutor coin branch can KO only a basic target (heads=%s)",
  (heads) => {
    const g = f.testGame(
      [f.source("GC-000470"), palm, pack],
      [
        ...opening,
        evolve(palm),
        f.attach(pack),
        strike(palm, 1),
        ...(heads ? [prize("A"), promote("B")] : [f.host(), prize("A")]),
      ],
      { B: [f.dummy, basic("basic bench", { hp: 600 })], bench: { B: [1] }, tape: [heads] },
    );
    expect(g.s.events.filter((e) => e.type === "knockout")).toHaveLength(1);
  },
);
test("Alolan Exeggutor does not knock out protected basic target", () => {
  const g = f.testGame(
    [f.source("GC-000470"), palm, pack],
    [...opening, evolve(palm), f.attach(pack), strike(palm, 1)],
    {
      B: [basic("protected", { hp: 600, protections: { preventAttackEffects: true } })],
      tape: [true],
    },
  );
  expect(g.s.events.filter((e) => e.type === "knockout")).toHaveLength(0);
});

test("Sinistcha blocked counters do not return grass or shuffle (official Q&A)", () => {
  const g = f.testGame(
    [f.source("GC-000465"), tea, f.G, f.G, pack, f.pay(2)],
    [f.play(f.pay(2)), f.pick(2), ...opening, evolve(tea), f.attach(pack), strike(tea), f.host()],
    { B: [basic("protected", { hp: 600, protections: { preventAttackEffects: true } })] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(0);
  expect(g.s.players.A.discard).toHaveLength(3);
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(0);
});
test("Alolan Exeggutor can distribute any number of hand basic energy across different recipients", () => {
  const g = f.testGame(
    [f.source("GC-000470"), palm, pack, f.G, f.L, f.dummy],
    [...opening, evolve(palm), f.attach(pack), strike(palm), f.pick(2), f.host(), f.host(1)],
    { bench: { A: [5] } },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(2);
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
  expect(g.s.players.B.active!.damageCounters).toBe(15);
});
test("Alolan Exeggutor permits zero hand energy attachment", () => {
  const g = f.testGame(
    [f.source("GC-000470"), palm, pack, f.G],
    [...opening, evolve(palm), f.attach(pack), strike(palm), f.pick(0)],
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
  expect(g.s.players.B.active!.damageCounters).toBe(15);
});
