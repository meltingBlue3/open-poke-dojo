import { restoreMatch } from "@open-poke-dojo/engine";
import { expect, it } from "vitest";
import { Energy, queryEffectiveEnergyUnits, type CardDefinition } from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, identity, order } from "./duel.js";
import {
  source,
  dummy,
  G,
  pass,
  hit,
  play,
  attach,
  check,
  cardIndex,
  notPlayable,
  pick,
  opt,
  pay,
  testGame,
  host,
} from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";
const equip = (c: CardDefinition, slot = 0): ScenarioStep => ({
  handAct: (hand, g) => ({ kind: "tool", card: hand(cardIndex(g, c)), target: slot }),
});
const evolve = (c: CardDefinition): ScenarioStep => ({
  handAct: (hand, g) => ({ kind: "evolve", target: 0, card: hand(cardIndex(g, c)) }),
});
const stage = basic("evolved", { basic: false, stage: "stage1", evolvesFrom: dummy.name });
const wave = basic("spread", {
  attacks: [
    { id: "wave", name: "wave", damage: 50, cost: [], targets: { benchDamage: 50, all: true } },
  ],
});
const counts = (a: number, b: number): ScenarioStep =>
  check((s) => {
    expect(s.players.A.active!.damageCounters).toBe(a);
    expect(s.players.B.active!.damageCounters).toBe(b);
  });
it.each([0, 1])("Jet switches only when attached from hand to a bench slot %i", (slot) => {
  const t = source("GC-001471"),
    bench = basic("jet passenger");
  testGame(
    [dummy, t, bench],
    [
      attach(t, slot),
      check((s) => expect(s.players.A.active!.attachments).toHaveLength(1)),
      check((s, g) => {
        const c = s.players.A.active!.layers[0]!.card;
        expect(g.config.content.prints[s.instances[c]!.printId]!.gameplayId).toBe(
          (slot ? bench : dummy).gameplayId,
        );
      }),
    ],
    { bench: { A: [2] } },
  );
});
it("Boomerang returns after the host attack, but an opponent hammer keeps it discarded", () => {
  const t = source("GC-001594"),
    hammer = source("GC-001738"),
    mon = basic("boomer", {
      attacks: [
        {
          id: "boomer",
          name: "Discard",
          cost: [],
          damage: 20,
          a5Effect: [{ kind: "discard_attached_energy", target: "active", count: "all" }],
        },
      ],
    });
  testGame(
    [mon, t],
    [
      attach(t),
      hit("boomer"),
      check((s) => expect(s.players.A.active!.attachments).toHaveLength(1)),
      play(hammer),
      { promptDecide: ["B", (p) => ({ kind: "select_cards", cards: [String(p.options[0])] })] },
      check((s) => {
        expect(s.players.A.active!.attachments).toHaveLength(0);
        expect(s.players.A.discard).toHaveLength(1);
      }),
    ],
    { B: [dummy, hammer] },
  );
});
it("Medical heals the actual damaged bench host by 30, not the active", () => {
  const t = source("GC-001486");
  testGame(
    [dummy, t, basic("bench")],
    [
      pass,
      hit("wave"),
      attach(t, 1),
      check((s) => {
        expect(s.players.A.active!.damageCounters).toBe(5);
        expect(s.players.A.bench[0]!.damageCounters).toBe(2);
      }),
    ],
    { B: [wave], bench: { A: [2] } },
  );
});
const reattach = (c: CardDefinition): CardDefinition => ({
  ...identity("put " + c.name + " into play"),
  category: "trainer",
  subtype: "item",
  requires: "none",
  effect: [
    { kind: "attach_deck_energy", max: 1, specialOnly: true, energyName: c.name, sameHost: true },
  ],
});
it.each(["GC-001486", "GC-001641"])("%s does not trigger on a deck attachment", (gid) => {
  const t = source(gid),
    item = reattach(t);
  testGame(
    [dummy, item, ...Array<CardDefinition>(14).fill(G), t],
    [
      pass,
      hit("wave"),
      play(item),
      pick(),
      host(),
      check((s) => {
        expect(s.players.A.active!.damageCounters).toBe(5);
        expect(s.players.A.hand).toHaveLength(7);
        expect(s.players.A.active!.attachments).toHaveLength(1);
      }),
    ],
    { B: [wave] },
  );
});
it("Rich energy: ACE SPEC, draw four from hand", () => {
  const t = source("GC-001641");
  expect(t.ruleTags).toContain("ace_spec");
  testGame([dummy, t], [attach(t), check((s) => expect(s.players.A.hand).toHaveLength(10))]);
});
it.each(["GC-001706", "GC-001839"])(
  "%s reserves two counters for active damage, never for bench damage",
  (gid) => {
    const t = source(gid);
    for (const slot of [0, 1])
      testGame(
        [dummy, t, basic("bench")],
        [
          gid === "GC-001839" ? equip(t, slot) : attach(t, slot),
          pass,
          hit("wave"),
          counts(5, slot ? 0 : 2),
        ],
        { B: [wave], bench: { A: [2] } },
      );
  },
);
it.each(["GC-001714", "GC-001724"])("%s recomputes energy across evolution and expiry", (gid) => {
  const t = source(gid),
    prism = gid === "GC-001714";
  const units = (expected: number[][]): ScenarioStep =>
    check((s, g) =>
      expect(queryEffectiveEnergyUnits(rulesPosition(s, g.scripts), s.players.A.active!)).toEqual(
        expected,
      ),
    );
  const all = Object.values(Energy).filter((x) => x !== Energy.Colorless);
  testGame(
    [dummy, t, stage],
    [
      pass,
      pass,
      attach(t),
      units(prism ? [all] : [[Energy.Colorless]]),
      evolve(stage),
      units(prism ? [[Energy.Colorless]] : Array.from({ length: 3 }, () => [Energy.Colorless])),
      pass,
      units(prism ? [[Energy.Colorless]] : []),
    ],
  );
});
it.each([true, false])(
  "Binding Mochi only adds 40 against active and only when poisoned: %s",
  (poison) => {
    const t = source("GC-001578"),
      condition: CardDefinition = {
        ...identity("poison"),
        category: "trainer",
        subtype: "item",
        requires: "none",
        effect: [{ kind: "condition", side: "self", spec: { kind: "poison" } }],
      };
    testGame(
      [wave, t, condition],
      [
        equip(t),
        ...(poison ? [play(condition)] : []),
        hit("wave"),
        check((s) => {
          expect(s.players.B.active!.damageCounters).toBe(poison ? 9 : 5);
          expect(s.players.B.bench[0]!.damageCounters).toBe(5);
        }),
      ],
      { B: [dummy, basic("bench")], bench: { B: [1] } },
    );
  },
);

const mon = basic("second host"),
  psych = source("GC-001788");
const filler = (n: number) => Array<CardDefinition>(n).fill(G);
const privateState = check((s, g) => {
  const copy = structuredClone(s),
    step = copy.stack.at(-1)!.stepState;
  if (step?.kind !== "behavior") throw Error("expected persisted scope");
  step.data.extra = "spoof";
  expect(restoreMatch(copy, g.config, g.scripts).status).not.toBe("restored");
});
it("Moonlit Hill requires basic Psychic in hand, heals all own damaged, once per turn", () => {
  const t = source("GC-001423"),
    wave = basic("spread", {
      attacks: [
        { id: "wave", name: "wave", cost: [], damage: 50, targets: { all: true, benchDamage: 50 } },
      ],
    });
  testGame(
    [dummy, t, psych, mon],
    [
      { handAct: (h, g) => ({ kind: "stadium", card: h(cardIndex(g, t)) }) },
      check((_, g) => expect(g.actions()).not.toContainEqual({ kind: "use_stadium" })),
      pass,
      hit("wave"),
      { act: { kind: "use_stadium" } },
      pick(),
      check((s, g) => {
        expect(s.players.A.active!.damageCounters).toBe(2);
        expect(s.players.A.bench[0]!.damageCounters).toBe(2);
        expect(g.actions()).not.toContainEqual({ kind: "use_stadium" });
      }),
    ],
    { B: [wave], bench: { A: [3] } },
  );
});
it("Glass Trumpet gated by Tera, attaches to two distinct Colorless bench targets", () => {
  const t = source("GC-001612"),
    c = pay(2),
    tera = basic("tera", { ruleTags: ["tera"] }),
    neutral = basic("neutral", { attribute: Energy.Colorless });
  testGame([dummy, t, c, G, G, neutral], [play(c), pick(2), notPlayable(t)], { bench: { A: [5] } });
  testGame(
    [tera, t, c, G, G, neutral, neutral],
    [
      notPlayable(t),
      play(c),
      pick(2),
      play(t),
      opt(1),
      host(),
      pick(),
      privateState,
      opt(1),
      host(),
      pick(),
      check((s) => expect(s.players.A.bench.map((h) => h.attachments.length)).toEqual([1, 1])),
    ],
    { bench: { A: [5, 6] } },
  );
});
it("Poppy keeps one source and one other destination, 1 or 2 actual Energy cards", () => {
  const t = source("GC-001483");
  testGame(
    [dummy, t, mon, G, G],
    [
      pass,
      pass,
      notPlayable(t),
      attach(G),
      pass,
      pass,
      attach(G),
      play(t),
      opt(1),
      host(),
      pick(2),
      privateState,
      host(),
      check((s) => {
        expect(s.players.A.active!.attachments).toHaveLength(0);
        expect(s.players.A.bench[0]!.attachments).toHaveLength(2);
      }),
    ],
    { bench: { A: [2] } },
  );
});
it("Janine attaches to distinct Darkness hosts only and poisons the active iff attached", () => {
  const t = source("GC-001582"),
    dark = basic("Dark", { attribute: Energy.Darkness }),
    energy: CardDefinition = {
      ...identity("dark energy"),
      category: "energy",
      basic: true,
      provides: [Energy.Darkness],
    };
  for (const slot of [0, 1])
    testGame(
      [dark, t, dark, mon, ...filler(11), energy],
      [
        pass,
        pass,
        play(t),
        pick(),
        host(slot),
        check((s) => {
          expect(!!s.players.A.active!.conditions.poison).toBe(!slot);
          expect(
            [s.players.A.active!, ...s.players.A.bench].map((h) => h.attachments.length),
          ).toEqual(slot ? [0, 1, 0] : [1, 0, 0]);
        }),
      ],
      { bench: { A: [2, 3] }, tape: [order(44)] },
    );
});
it("Geeta seat-scoped lock covers a new arrival switched active, expires on time and never locks the rival", () => {
  const t = source("GC-001489"),
    jet = source("GC-001471"),
    newcomer = basic("newcomer");
  const blocked = check((_, g) => expect(g.actions().some((a) => a.kind === "attack")).toBe(false));
  testGame(
    [dummy, t, jet, newcomer],
    [
      pass,
      pass,
      play(t),
      pick(2),
      host(),
      blocked,
      { handAct: (h, g) => ({ kind: "play", card: h(cardIndex(g, newcomer)) }) },
      attach(jet, 1),
      blocked,
      pass,
      hit("hit"),
      check((_, g) => expect(g.actions().some((a) => a.kind === "attack")).toBe(true)),
    ],
    { tape: [order(43)] },
  );
});
it("Janine splits two basic Darkness cards across distinct hosts, permits zero and rejects a forged host", () => {
  const t = source("GC-001582"),
    d = basic("eligible", { attribute: Energy.Darkness }),
    energy = source("GC-001790");
  for (const n of [0, 2])
    testGame(
      [d, t, d, ...filler(12), energy, energy],
      [
        pass,
        pass,
        play(t),
        pick(n),
        ...(n ? [host(), privateState, host()] : []),
        check((s) => {
          expect(s.players.A.active!.attachments.length).toBe(n / 2);
          expect(s.players.A.bench[0]!.attachments.length).toBe(n / 2);
          expect(!!s.players.A.active!.conditions.poison).toBe(n > 0);
        }),
      ],
      { bench: { A: [2] }, tape: [order(45 - n)] },
    );
});
it("Moonlit Hill will not accept ordinary hand cards or non-Psychic basic energy", () => {
  const t = source("GC-001423");
  testGame(
    [dummy, t, ...filler(14)],
    [
      { handAct: (h, g) => ({ kind: "stadium", card: h(cardIndex(g, t)) }) },
      pass,
      hit("hit"),
      check((_, g) => expect(g.actions()).not.toContainEqual({ kind: "use_stadium" })),
    ],
  );
});
