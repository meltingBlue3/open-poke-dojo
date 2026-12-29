import {
  Energy,
  canLeaveDiscard,
  queryEffectiveRetreat,
  queryEffectiveAttackCost,
  pokemon,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import type { ScenarioStep } from "./table-scenarios.js";
import { expect, it } from "vitest";
import { basic, identity, order } from "./duel.js";
import {
  testGame,
  source,
  attach,
  play,
  pick,
  host,
  pass,
  hit,
  dummy,
  G,
  L,
  check,
  notPlayable,
  pay,
} from "./m71-fixture.js";
import { item, opening, field, use, noUse, promote, evolve, equip, pad } from "./m710-fixture.js";

const power: CardDefinition = {
  ...identity("rainbow"),
  category: "energy",
  basic: false,
  energyProfile: { units: Array(5).fill(Object.values(Energy)) },
};
const eevee = source("P133.18723"),
  sylveon = source("Y1507"),
  tree = source("Y1545");
it.each([0, 1])("Transform Start replaces only on selection %i", (n) => {
  const g = testGame(
    [...pad([source("Y1074.11495"), G], 14), eevee],
    [attach(G), { act: { kind: "ability", target: 0, slot: "F0125" } }, pick(n)],
    { tape: [order(46 - n)] },
  );
  const p = g.s.players.A;
  expect(pokemon(g.s, p.active!).name).toBe(n ? "伊布" : "百变怪");
  expect(p.discard).toHaveLength(2 * n);
  expect(p.active!.attachments).toHaveLength(1 - n);
});
it.each([0, 1, 2])("Great Tree resolves %i stages in one shuffle", (n) => {
  const g = testGame(
    [...pad([source("P0155"), tree]), source("P0156"), source("P0157")],
    [
      field(tree),
      noUse,
      ...opening,
      use,
      host(),
      pick(Number(n > 0)),
      ...(n ? [pick(n - 1)] : []),
      noUse,
    ],
    { tape: [order(45 - n)] },
  );
  expect(g.s.players.A.active!.layers).toHaveLength(n + 1);
});
it.each([true, false])(
  "Angelite checks the last turn after timing or line permission %s",
  (fast) => {
    const g = testGame(
      [fast ? eevee : source("Y1562"), sylveon, power],
      [
        ...(fast ? [] : opening),
        evolve(sylveon),
        attach(power),
        hit("E0963"),
        pick(2),
        pass,
        { rejected: [{ kind: "attack", attack: "E0963" }, "rejected"] },
      ],
      {
        B: [dummy, basic("one"), basic("two")],
        bench: { B: [1, 2] },
        tape: [order(fast ? 49 : 48)],
      },
    );
    expect(g.s.players.B.bench).toHaveLength(0);
  },
);
it.each([true, false])("Discarded top copy excludes rule boxes %s", (box) => {
  const g = testGame(
    [
      ...pad([basic("呆呆兽"), source("P199.18642"), power]),
      box ? source("Y1562") : source("P810.19939"),
    ],
    [
      ...opening,
      evolve(source("P199.18642")),
      attach(power),
      hit("E2356"),
      ...(box ? [] : [{ decide: ["A", { kind: "resolve", index: 0 }] } as ScenarioStep]),
    ],
  );
  expect(g.s.players.A.discard).toHaveLength(1);
  expect(g.s.players.B.active!.damageCounters).toBe(box ? 0 : 4);
});
it.each([true, false])("Crystal reduces a typed cost only for Tera %s", (tera) => {
  const a = basic("user", {
    ruleTags: tera ? ["tera", "ex"] : [],
    attacks: [{ id: "strike", name: "strike", cost: [Energy.Fire], damage: 10 }],
  });
  testGame(
    [a, source("Y1475")],
    [
      equip(source("Y1475")),
      check((_, g) => expect(g.actions().some((x) => x.kind === "attack")).toBe(tera)),
    ],
  );
});
it.each([true, false])("ACE Canceler checks the tool before hand play %s", (tool) => {
  const ace = source("Y1545");
  testGame(
    [source("P649.18703"), source("Y1475")],
    [
      ...(tool ? [equip(source("Y1475"))] : []),
      pass,
      check((_, g) => expect(g.actions().some((x) => x.kind === "stadium")).toBe(!tool)),
    ],
    { B: [dummy, ace] },
  );
});
it.each([true, false])("Neutral Center protects only non-rule defenders %s", (box) => {
  const g = testGame(
    [basic("attacker", { ruleTags: ["ex"] }), source("Y1492")],
    [field(source("Y1492")), hit("hit")],
    { B: [basic("defender", { ruleTags: box ? ["ex"] : [] })] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(box ? 1 : 0);
});
it("Magnetic Charge attaches both Lightning to a single bench host", () => {
  const cost = pay(2);
  const g = testGame(
    [source("P081.15983"), dummy, L, L, cost, power],
    [play(cost), pick(2), attach(power), hit("E5122"), pick(2), host()],
    { bench: { A: [1] } },
  );
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(2);
});
it("Poké Vital A requires a damaged recipient", () => {
  const potion = source("Y1469");
  testGame(
    [dummy, potion],
    [
      notPlayable(potion),
      pass,
      hit("hit"),
      play(potion),
      host(),
      check((s) => expect(s.players.A.active!.damageCounters).toBe(0)),
    ],
  );
});
it.each([0, 1, 2])("Alloy Build accepts %i metal attachments before Metal Defender", (n) => {
  const steel: CardDefinition = {
    ...identity("steel"),
    category: "energy",
    basic: true,
    provides: [Energy.Metal],
  };
  const cost = pay(2),
    bridge = source("Y1511");
  const g = testGame(
    [basic("铝钢龙"), steel, steel, cost, bridge, power],
    [
      play(cost),
      pick(2),
      ...opening,
      evolve(bridge),
      pick(n),
      ...Array.from({ length: n }, () => host()),
      attach(power),
      hit("E2847"),
      hit("hit"),
    ],
    { B: [basic("fire", { hp: 500, attribute: Energy.Fire })] },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(n + 1);
  expect(g.s.players.A.active!.damageCounters).toBe(1);
});
it.each([true, false])("Memory Spiral shares bench attacks only with the host %s", (active) => {
  const mew = source("Y1191.21688"),
    grookey = source("P810.19939");
  testGame(
    active ? [mew, grookey, power] : [dummy, mew, power],
    [
      attach(power),
      check((_, g) =>
        expect(
          g.actions().some((a) => a.kind === "attack" && a.attack.startsWith("std.memory-spiral:")),
        ).toBe(active),
      ),
    ],
    { bench: { A: [1] } },
  );
});
it.each([true, false])("Sea Tunnel mills three cards per heads %s", (heads) => {
  const trio = source("P0961");
  const g = testGame(
    [basic("海地鼠"), trio, power],
    [...opening, evolve(trio), attach(power), hit("E0451")],
    { tape: [true, heads, false] },
  );
  expect(g.s.players.B.discard).toHaveLength(heads ? 6 : 3);
});

it.each([true, false])("Miracle Kiss grants one extra prize on heads=%s", (heads) => {
  const kiss = source("P468.18645"),
    middle = {
      ...basic("波克基古"),
      basic: false,
      stage: "stage1" as const,
      evolvesFrom: "波克比",
    };
  const g = testGame(
    [basic("波克比"), middle, kiss, power],
    [
      ...opening,
      evolve(middle),
      ...opening,
      evolve(kiss),
      attach(power),
      hit("D1845"),
      { decide: ["A", heads ? { kind: "prize", slots: [0, 1] } : { kind: "prize", slot: 0 }] },
      promote("B"),
    ],
    { B: [basic("victim"), dummy], bench: { B: [1] }, tape: [heads] },
  );
  expect(g.s.players.A.prizes.filter((p) => !p.card)).toHaveLength(heads ? 2 : 1);
});
it.each(["trainer", "ability", "attack", "rule"] as const)(
  "Mycelium checks destination and source %s",
  (cause) => {
    const cost = pay(1),
      mon = source("P0949.14666");
    const g = testGame(
      [dummy, cost, G],
      [play(cost), pick(), pass, pass, pass, evolve(mon), pass],
      { B: [source("P0948.14665"), mon] },
    );
    const s = { ...g.s, behaviors: g.scripts },
      card = s.players.A.discard[0]!;
    expect(canLeaveDiscard(s, card, "hand", cause)).toBe(!["trainer", "ability"].includes(cause));
    expect(canLeaveDiscard(s, card, "deck", cause)).toBe(true);
  },
);
it.each(["Y1469", "Y1492"])("Only the discarded copy of %s is sealed", (id) => {
  const card = source(id);
  const g = testGame(
    [dummy, card],
    id === "Y1469" ? [pass, hit("hit"), play(card), host()] : [field(card), pass, field(tree)],
    { B: [dummy, tree] },
  );
  const s = { ...g.s, behaviors: g.scripts },
    sealed = s.players.A.discard[0]!;
  for (const to of ["deck", "hand"] as const)
    expect(canLeaveDiscard(s, sealed, to, "attack")).toBe(false);
  expect(canLeaveDiscard(s, sealed, "lost_zone", "trainer")).toBe(true);
});
it("Drum Beat taxes both costs for one opposing turn", () => {
  const middle = {
      ...basic("啪咚猴"),
      basic: false,
      stage: "stage1" as const,
      evolvesFrom: "敲音猴",
    },
    final = source("P812.17399");
  const costs = (n: number) =>
    check((state, g) => {
      const s = { ...state, behaviors: g.scripts },
        target = s.players.B.active!;
      expect(queryEffectiveRetreat(s, target)).toBe(1 + n);
      expect(queryEffectiveAttackCost(s, target, pokemon(s, target).attacks[0]!)).toHaveLength(n);
    });
  testGame(
    [source("P810.19939"), middle, final, G],
    [
      ...opening,
      evolve(middle),
      ...opening,
      evolve(final),
      attach(G),
      hit("E3017"),
      costs(1),
      pass,
      costs(0),
    ],
  );
});
it.each([true, false])(
  "Deep Memory grants lower-layer attacks only while in play %s",
  (present) => {
    const a = source("P0949.14666");
    testGame(
      [source("P0948.14665"), a, source("P369.16284"), power],
      [
        ...opening,
        evolve(a),
        attach(power),
        check((_, g) =>
          expect(
            g.actions().some((x) => x.kind === "attack" && x.attack.startsWith("std.deep-memory:")),
          ).toBe(present),
        ),
      ],
      { bench: { A: present ? [2] : [] } },
    );
  },
);
it.each([true, false])("Anti-Plasma checks the rival discard, Colress=%s", (yes) => {
  const trainer = item(yes ? "阿克罗玛的执念" : "访客", { kind: "draw_cards", count: 1 });
  const g = testGame([source("P646.18717"), G], [attach(G), pass, play(trainer), pass], {
    B: [dummy, trainer],
  });
  expect(g.actions().some((a) => a.kind === "attack")).toBe(yes);
});
it.each([true, false])("Dazzling Gaze taxes only from the active position %s", (active) => {
  const bird = source("Y1363"),
    base = basic("飘飘雏");
  const g = testGame(
    active ? [base, bird, power] : [dummy, base, bird, power],
    [
      ...opening,
      evolve(bird, active ? 0 : 1),
      attach(power),
      ...(active ? [hit("E2601")] : [pass]),
    ],
    { bench: { A: active ? [] : [1] } },
  );
  expect(g.actions().some((a) => a.kind === "attack")).toBe(!active);
  expect(g.s.players.B.active!.damageCounters).toBe(active ? 18 : 0);
});
it.each([true, false])("Hop damage bonus never stacks or rescues a failed attack %s", (failed) => {
  const lax = source("P0143"),
    bird = source("P0845");
  const g = testGame(
    [failed ? bird : lax, lax, power],
    [attach(power), hit(failed ? "E2920" : "E1920")],
    { bench: { A: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(failed ? 0 : 17);
});
