import { expect, test } from "vitest";
import { Energy, readMatch } from "@open-poke-dojo/engine";
import { basic, observers, order } from "./duel.js";
import {
  attach,
  cardIndex,
  check,
  drain,
  dummy,
  F,
  G,
  hit,
  host,
  L,
  opt,
  pass,
  pay,
  pick,
  play,
  prompt,
  source,
  testGame,
} from "./m71-fixture.js";
import { opening, pad, paired, secret } from "./m710-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

const miraidon = source("GC-001376"),
  chien = source("GC-001432"),
  squawk = source("GC-001413"),
  koraidon = source("GC-001381"),
  leaves = source("GC-001506"),
  W = source("GC-001786");
const ability = (slot: string, target = 0): ScenarioStep => ({
  act: { kind: "ability", target, slot },
});
const noAbility = (slot: string, target = 0) =>
  check((_, g) => {
    const act = { kind: "ability", target, slot } as const;
    expect(g.actions()).not.toContainEqual(act);
    expect(g.rejected(act)).toBe("rejected");
  });
const benchPlay = (c: ReturnType<typeof source>): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "play", card: h(cardIndex(g, c)) }),
});
const hiddenSearch = check((s, g) => {
  for (const o of observers.slice(1)) {
    const v = readMatch(s, o, g.scripts);
    expect(v).toMatchObject({ viewing: null, prompt: null });
    expect(JSON.stringify(v)).not.toContain("searchRef");
  }
});

test("Tandem Unit limits search to Lightning Basics and benches two", () => {
  const lightning = basic("Lightning", { attribute: Energy.Lightning });
  const evolved = basic("evolved Lightning", {
    attribute: Energy.Lightning,
    basic: false,
    stage: "stage1",
    evolvesFrom: lightning.name,
  });
  const g = paired((swap) => ({
    A: [...pad([miraidon, G]), lightning, evolved, miraidon, ...secret(swap)],
    steps: [
      ability("F0048"),
      hiddenSearch,
      prompt((p) => {
        expect(p.options).toEqual([p.candidates![1]!.searchRef, p.candidates![3]!.searchRef]);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      noAbility("F0048"),
    ],
    tape: [order(44)],
  }));
  expect(g.s.players.A.bench.map((h) => h.layers[0]!.card)).toEqual(["A:15", "A:17"]);
});
test("Tandem Unit requires space and a deck; an unsuccessful private search still shuffles", () => {
  testGame([miraidon, dummy, dummy, dummy, dummy, basic("last bench")], [noAbility("F0048")], {
    bench: { A: [1, 2, 3, 4, 5] },
  });
  const empty = drain("self");
  testGame([miraidon, empty], [play(empty), noAbility("F0048")]);
  const g = testGame([miraidon], [ability("F0048"), pick(0)], { tape: [order(46)] });
  expect(g.s.players.A.bench).toHaveLength(0);
});
test("Shivery Chill searches only basic Water in active; Hail Blade discards field Water", () => {
  const g = paired((swap) => ({
    A: [...pad([chien, W, W]), W, G, ...secret(swap)],
    tape: [order(45)],
    steps: [
      ability("F0074"),
      hiddenSearch,
      prompt((p) => {
        expect(p.options).toEqual([p.candidates![1]!.searchRef]);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      noAbility("F0074"),
      attach(W),
      ...opening,
      attach(W),
      hit("E0219"),
      prompt((p) => {
        expect(p.options).toHaveLength(2);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
  }));
  expect(g.s.players.B.active!.damageCounters).toBe(12);
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  testGame([dummy, chien], [noAbility("F0074", 1)], { bench: { A: [1] } });
});
test("Squawk shared opening quota, including empty-deck hand discard", () => {
  const g = testGame(
    [squawk, squawk, G, G],
    [
      ability("F0110"),
      noAbility("F0110", 1),
      ...opening,
      noAbility("F0110"),
      noAbility("F0110", 1),
    ],
    { bench: { A: [1] } },
  );
  expect(g.s.players.A.discard.length).toBeGreaterThanOrEqual(2);
  const empty = drain("self");
  const d = testGame([squawk, empty], [play(empty), ability("F0110")]);
  expect(d.s.players.A.hand).toHaveLength(0);
});
test("Motivate attaches two Basic Energy to one chosen bench; none from special Energy", () => {
  const payment = pay(2);
  const g = testGame(
    [squawk, dummy, dummy, payment, G, W, L],
    [
      play(payment),
      pick(2),
      attach(L),
      hit("E0382"),
      prompt((p) => {
        expect(p.options).toHaveLength(2);
        expect(p.min).toBe(1);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      host(1),
    ],
    { bench: { A: [1, 2] } },
  );
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(0);
  expect(g.s.players.A.bench[1]!.attachments).toHaveLength(2);
});
test("Dino Cry requires discard Fighting, targets only Basic Fighting, and ends turn after both assignments", () => {
  const payment = pay(2);
  const fight = basic("Fighting Basic", { attribute: Energy.Fighting });
  const evolved = basic("Fighting evolution", {
    attribute: Energy.Fighting,
    basic: false,
    stage: "stage1",
    evolvesFrom: fight.name,
  });
  const g = testGame(
    [koraidon, fight, dummy, payment, F, F, evolved],
    [
      noAbility("F0099"),
      play(payment),
      pick(2),
      ability("F0099"),
      pick(2),
      prompt((p) => {
        expect(p.options).toHaveLength(2);
        return { kind: "select_target", target: String(p.options[0]) };
      }),
      host(1),
    ],
    { bench: { A: [1, 2] }, granular: true },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
  expect(g.s.current).toBe("B");
});
test("Rapid Vernier moves only after a successful optional hand-play switch, then permits multiple Energy", () => {
  const g = testGame(
    [dummy, dummy, leaves, G, W],
    [attach(G), ...opening, attach(W, 1), benchPlay(leaves), opt(1), opt(1), pick(2)],
    { bench: { A: [1] }, granular: true },
  );
  expect(g.s.players.A.active!.layers[0]!.card).toBe("A:2");
  expect(g.s.players.A.active!.attachments).toHaveLength(2);
  expect(g.s.players.A.bench.every((h) => h.attachments.length === 0)).toBe(true);
  const skipped = testGame([dummy, leaves, G], [attach(G), benchPlay(leaves), opt(0)]);
  expect(skipped.s.players.A.active!.layers[0]!.card).toBe("A:0");
  const setup = testGame([dummy, leaves], [], { bench: { A: [1] } });
  expect(setup.s.players.A.active!.layers[0]!.card).toBe("A:0");
});

// RFC witness: unconditional recoil is applied before A5's direct KO effect.
// The official ruling says the attacker takes no damage when the KO was prevented.
test("RFC: existing recoil cannot depend on a successful protected-target KO", () => {
  const attacker = basic("RFC conditional recoil", {
    hp: 230,
    attacks: [
      {
        id: "rfc",
        name: "Conditional recoil",
        damage: 0,
        cost: [],
        recoil: { user: 200 },
        a5Effect: [{ kind: "behavior", id: "knockout.defender" }],
      },
    ],
  });
  const protectedTarget = basic("RFC protected target", {
    hp: 600,
    protections: { preventAttackEffects: true },
  });
  const g = testGame([attacker], [hit("rfc")], { B: [protectedTarget] });
  expect(g.s.players.B.active!.damageCounters).toBe(0);
  expect(g.s.players.A.active!.damageCounters).toBe(20);
});

test("Rapid Vernier stops on blocked switching, without offering energy transfer", () => {
  const immovable = basic("Immovable", { protections: { preventSwitch: true } });
  const g = testGame([immovable, leaves, G], [attach(G), benchPlay(leaves), opt(1)]);
  expect(g.s.players.A.active!.layers[0]!.card).toBe("A:0");
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
});

test("Opening redraw also functions with an empty hand or on the second player's first turn", () => {
  const payment = pay(6);
  const g = testGame(
    [squawk, payment, G, G, G, G, G, G],
    [play(payment), pick(6), ability("F0110")],
  );
  expect(g.s.players.A.hand).toHaveLength(6);
  const b = testGame([dummy], [pass, ability("F0110")], { B: [squawk, G] });
  expect(b.s.players.B.hand).toHaveLength(6);
});
