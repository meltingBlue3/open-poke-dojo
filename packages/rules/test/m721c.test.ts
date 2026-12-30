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
const eevee = source("GC-000527"),
  sylveon = source("GC-001604"),
  tree = source("GC-001638");
it.each([0, 1])("Transform Start replaces only on selection %i", (n) => {
  const g = testGame(
    [...pad([source("GC-001340"), G], 14), eevee],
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
    [...pad([source("GC-000038"), tree]), source("GC-000039"), source("GC-000040")],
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
      [fast ? eevee : source("GC-001648"), sylveon, power],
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
      ...pad([basic("呆呆兽"), source("GC-000593"), power]),
      box ? source("GC-001648") : source("GC-001245"),
    ],
    [
      ...opening,
      evolve(source("GC-000593")),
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
    [a, source("GC-001577")],
    [
      equip(source("GC-001577")),
      check((_, g) => expect(g.actions().some((x) => x.kind === "attack")).toBe(tera)),
    ],
  );
});
it.each([true, false])("ACE Canceler checks the tool before hand play %s", (tool) => {
  const ace = source("GC-001638");
  testGame(
    [source("GC-001089"), source("GC-001577")],
    [
      ...(tool ? [equip(source("GC-001577"))] : []),
      pass,
      check((_, g) => expect(g.actions().some((x) => x.kind === "stadium")).toBe(!tool)),
    ],
    { B: [dummy, ace] },
  );
});
it.each([true, false])("Neutral Center protects only non-rule defenders %s", (box) => {
  const g = testGame(
    [basic("attacker", { ruleTags: ["ex"] }), source("GC-001593")],
    [field(source("GC-001593")), hit("hit")],
    { B: [basic("defender", { ruleTags: box ? ["ex"] : [] })] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(box ? 1 : 0);
});
it("Magnetic Charge attaches both Lightning to a single bench host", () => {
  const cost = pay(2);
  const g = testGame(
    [source("GC-000172"), dummy, L, L, cost, power],
    [play(cost), pick(2), attach(power), hit("E5122"), pick(2), host()],
    { bench: { A: [1] } },
  );
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(2);
});
it("Poké Vital A requires a damaged recipient", () => {
  const potion = source("GC-001570");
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
    bridge = source("GC-001607");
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
  const mew = source("GC-001373"),
    grookey = source("GC-001245");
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
  const trio = source("GC-000368");
  const g = testGame(
    [basic("海地鼠"), trio, power],
    [...opening, evolve(trio), attach(power), hit("E0451")],
    { tape: [true, heads, false] },
  );
  expect(g.s.players.B.discard).toHaveLength(heads ? 6 : 3);
});

it.each([true, false])("Miracle Kiss grants one extra prize on heads=%s", (heads) => {
  const kiss = source("GC-000849"),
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
      mon = source("GC-000326");
    const g = testGame(
      [dummy, cost, G],
      [play(cost), pick(), pass, pass, pass, evolve(mon), pass],
      { B: [source("GC-000321"), mon] },
    );
    const s = { ...g.s, behaviors: g.scripts },
      card = s.players.A.discard[0]!;
    expect(canLeaveDiscard(s, card, "hand", cause)).toBe(!["trainer", "ability"].includes(cause));
    expect(canLeaveDiscard(s, card, "deck", cause)).toBe(true);
  },
);
it.each(["GC-001570", "GC-001593"])("Only the discarded copy of %s is sealed", (id) => {
  const card = source(id);
  const g = testGame(
    [dummy, card],
    id === "GC-001570" ? [pass, hit("hit"), play(card), host()] : [field(card), pass, field(tree)],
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
    final = source("GC-001247");
  const costs = (n: number) =>
    check((state, g) => {
      const s = { ...state, behaviors: g.scripts },
        target = s.players.B.active!;
      expect(queryEffectiveRetreat(s, target)).toBe(1 + n);
      expect(queryEffectiveAttackCost(s, target, pokemon(s, target).attacks[0]!)).toHaveLength(n);
    });
  testGame(
    [source("GC-001245"), middle, final, G],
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
    const a = source("GC-000326");
    testGame(
      [source("GC-000321"), a, source("GC-000767"), power],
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
  const g = testGame([source("GC-001086"), G], [attach(G), pass, play(trainer), pass], {
    B: [dummy, trainer],
  });
  expect(g.actions().some((a) => a.kind === "attack")).toBe(yes);
});
it.each([true, false])("Dazzling Gaze taxes only from the active position %s", (active) => {
  const bird = source("GC-001490"),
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
  const lax = source("GC-000035"),
    bird = source("GC-000187");
  const g = testGame(
    [failed ? bird : lax, lax, power],
    [attach(power), hit(failed ? "E2920" : "E1920")],
    { bench: { A: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(failed ? 0 : 17);
});
