import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { expandDeck, packageRules } from "@open-poke-dojo/cards";
import {
  advanceMatch,
  attacks,
  energyUnits,
  legalActions,
  lookup,
  queryAttackDamageModifiers,
  queryEffectiveMaxHP,
  queryEffectiveRetreat,
  readMatch,
  validateDeck,
  type Decision,
  type MatchState as S,
  type SeatId,
} from "@open-poke-dojo/engine";
import { materialize } from "@open-poke-dojo/rules";
import { buildPackage, readPackage, sha256 } from "../src/index.js";
import { playPair } from "../src/play.js";
import { act, answer, hand, input, permutation } from "./match.js";
import {
  attach,
  can,
  cycle,
  deck,
  outside,
  pass,
  play,
  prints,
  prompt,
  reject,
  resume,
  select,
  starter,
  target,
} from "./batch-fixture.js";

const bytes = readFileSync(
  new URL("../../../content/packages/cn-standard-7.2-b.json", import.meta.url),
);
const batch = readPackage(bytes, sha256);
const start = starter(batch, 19584);
const active = (s: S, seat: SeatId = "A") => s.players[seat].active!;
const actions = (s: S) => legalActions(s, s.current);
const attack = (s: S, attack: string) => act(s, { kind: "attack", attack });
const moves = (s: S) =>
  actions(s)
    .filter((a) => a.kind === "attack")
    .map((a) => a.attack);
const invoke = (s: S, slot: string, target = 0) => act(s, { kind: "ability", target, slot });
const hosts = (s: S, slot: string) =>
  actions(s).flatMap((a) => (a.kind === "ability" && a.slot === slot ? [a.target] : []));
const evolve = (s: S, id: number, target = 0, candy = false) =>
  act(s, {
    kind: "evolve",
    card: hand(s, s.current, id),
    target,
    ...(candy ? { candy: hand(s, s.current, 629) } : {}),
  });
const take = (s: S, seat: SeatId) => answer(s, seat, { kind: "prize", slots: [0] });
const promote = (s: S, seat: SeatId) => answer(s, seat, { kind: "promote", bench: 0 });
const rainbow = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
function invalid(s: S, decision: Decision) {
  const i = input(s, s.current, { type: "decision", decision });
  expect(advanceMatch(s, i)).toMatchObject({ status: "rejected", events: [] });
}

test("the Standard mirror freezes just 27 of 34 identities and keeps shared art and ACE SPEC limits distinct", () => {
  expect(batch.content.version).toBe("cn-standard-7.2-b");
  expect(batch.format).toBe("standard");
  expect(Object.keys(batch.content.definitions)).toHaveLength(34);
  expect(Object.keys(batch.content.prints)).toHaveLength(46);
  expect(batch.presets.map((p) => p.id)).toEqual(["dragapult-ex"]);
  const preset = batch.presets[0]!;
  expect(preset.cards.map((c) => [c.printId, c.count])).toEqual([
    [17534, 4],
    [17535, 4],
    [17606, 3],
    [18793, 1],
    [17712, 2],
    [17459, 2],
    [17460, 1],
    [19661, 1],
    [19600, 2],
    [19844, 1],
    [17626, 1],
    [19584, 1],
    [21846, 4],
    [13312, 4],
    [9432, 3],
    [23329, 1],
    [16424, 4],
    [21837, 3],
    [16941, 3],
    [964, 3],
    [17797, 2],
    [629, 1],
    [19934, 2],
    [16129, 2],
    [16126, 1],
    [21958, 3],
    [20668, 1],
  ]);
  const A = expandDeck(preset.cards);
  expect(A).toHaveLength(60);
  const rules = { ...packageRules, format: batch.format };
  const pair = materialize(batch.content, rules, { A, B: A });
  expect(pair?.rosters).toEqual({ A, B: A });
  expect(Object.keys(pair!.content.definitions)).toHaveLength(27);
  expect(Object.keys(pair!.content.prints)).toHaveLength(27);
  for (const [first, ...reprints] of [
    [19661, 20705, 21482],
    [17626, 20639],
  ] as const) {
    for (const id of reprints) expect(lookup(batch.content, id)).toBe(lookup(batch.content, first));
  }
  expect(validateDeck(deck([19661, 20705, 21482, 20705, 19661]), batch.content, rules)).toBe(false);
  for (const id of [17553, 20668])
    expect(validateDeck(deck([17534, 20668, id]), batch.content, rules)).toBe(false);
});

test("the packaged mirror finishes both ways with independent policies, no invariant violations and verified logs", () => {
  const { games } = playPair(batch, 42, "dragapult-ex", "dragapult-ex");
  expect(games).toHaveLength(2);
  for (const game of games) expect(game).toMatchObject({ reason: "ordinary", replay: "verified" });
  expect(games[0]).not.toEqual(games[1]);
}, 60000);

test("Dreepy and Drakloak pay for both colors, evolve once per turn and keep their attached units", () => {
  const one = cycle(attach(start([17534, 17535, 17606, 16129, 16126]), 16129));
  expect(moves(one)).toEqual(["D1791"]);
  expect(active(resume(attack(one, "D1791")), "B").damageCounters).toBe(1);
  const two = attach(one, 16126);
  expect(active(resume(attack(two, "D1792")), "B").damageCounters).toBe(4);
  const middle = evolve(two, 17535);
  expect(actions(middle).some((a) => a.kind === "evolve")).toBe(false);
  expect(active(resume(attack(middle, "D1793")), "B").damageCounters).toBe(7);
  const last = resume(evolve(cycle(middle), 17606));
  expect(hosts(last, "F0088")).toEqual([]);
  expect(moves(last)).toEqual(["D1794", "E0631"]);
  expect(active(attack(last, "D1794"), "B").damageCounters).toBe(7);
});

test("Recon Directive keeps both options private, bottoms only the remainder and uses one quota per host", () => {
  function prepare(top: number) {
    const opening = start(
      [17534, 17534, 17535, 17535, ...Array<number>(11).fill(16129), top, 16126],
      { benchA: [1] },
    );
    return evolve(evolve(cycle(opening), 17535), 17535, 1);
  }
  const before = prepare(21851);
  const mid = resume(invoke(before, "F0088"));
  const alternative = invoke(prepare(21850), "F0088");
  expect(prompt(mid).candidates?.map((c) => c.print)).toEqual([21851, 16126]);
  reject(mid, []);
  reject(mid, prompt(mid).options.map(String));
  const done = resume(select(mid, 16126));
  const other = select(alternative, 21850);
  for (const o of outside) {
    expect(readMatch(mid, o)).toEqual(readMatch(alternative, o));
    expect(readMatch(done, o)).toEqual(readMatch(other, o));
  }
  const { deck: prior } = before.players.A;
  expect(done.players.A.hand.at(-1)).toBe(prior[1]);
  expect(done.players.A.deck).toEqual([...prior.slice(2), prior[0]]);
  expect(done.random).toEqual(before.random);
  expect(done.players.A.deckEpoch).toBe(before.players.A.deckEpoch);
  expect(hosts(done, "F0088")).toEqual([1]);
  expect(hosts(cycle(done), "F0088")).toEqual([0, 1]);
});

test("Neo Upper Energy changes on Candy evolution. Phantom Dive waits until all six counters land, including on a Benched Tera", () => {
  const before = attach(
    start([17534, 17606, 629, 20668], { B: [17712, 17534, 17606, 629, 19584], benchB: [1, 4] }),
    20668,
  );
  expect(energyUnits(before, active(before))).toEqual([[11]]);
  const dragon = resume(evolve(cycle(before), 17606, 0, true));
  expect(energyUnits(dragon, active(dragon))).toEqual([rainbow, rainbow]);
  const both = pass(evolve(pass(dragon), 17606, 1, true));
  const mid = resume(attack(both, "E0631"));
  expect(mid.window).toBe("A5");
  expect(active(mid, "B").damageCounters).toBe(20);
  expect(mid.pendingPrizes).toEqual([]);
  for (const allocations of [
    [0, 0],
    [2, 3],
    [3, 4],
  ])
    invalid(mid, { kind: "allocate_counters", allocations });
  const due = resume(answer(mid, "A", { kind: "allocate_counters", allocations: [5, 1] }));
  expect(due.players.B.active).toBeNull();
  expect(due.players.B.bench.map((e) => e.damageCounters)).toEqual([5, 1]);
  const done = resume(promote(take(due, "A"), "B"));
  expect(active(done, "B").damageCounters).toBe(5);
  expect(done.current).toBe("B");
});

test.each([17626, 20639])(
  "Fezandipiti ex %i selects its recipient before damage, including a protected Tera and a Weak Benched Pokémon",
  (id) => {
    const before = cycle(
      attach(
        start([id, 16129, 16129, 16129], { B: [18793, 17534, 17606, 629, 17712], benchB: [1, 4] }),
        16129,
      ),
    );
    const half = attach(before, 16129);
    expect(moves(half)).toEqual([]);
    const ready = attach(pass(evolve(pass(half), 17606, 1, true)), 16129);
    const aim = resume(attack(ready, "E0316"));
    expect(aim.window).toBe("A4");
    expect(prompt(aim)).toMatchObject({ reason: "damage_target", targetSeat: "B" });
    expect(prompt(aim).options).toHaveLength(3);
    invalid(aim, { kind: "select_target", target: active(aim, "B").id });
    const weak = resume(target(aim, 0));
    expect(active(weak, "B").damageCounters).toBe(20);
    const ex = resume(target(attack(pass(weak), "E0316"), 0));
    expect(ex.pendingPrizes.map((p) => p.seat)).toEqual(["A", "A"]);
    const prizes = resume(answer(ex, "A", { kind: "prize", slots: [1, 3] }));
    expect(prizes.players.A.prizes.filter((p) => p.card)).toHaveLength(4);
    expect(prompt(prizes, "B").kind).toBe("promote");
    const protectedBench = resume(target(aim, 1));
    expect(protectedBench.players.B.bench[0]?.damageCounters).toBe(0);
    expect(protectedBench.events.find((e) => e.type === "attackDamageRecipients")).toMatchObject({
      targets: [],
    });
    const knockout = resume(target(aim, 2));
    expect(knockout.events.find((e) => e.type === "damage")).toMatchObject({
      trace: { D3: null, D4: null, D6: 100 },
    });
    expect(prints(knockout, knockout.players.B.discard)).toContain(17712);
    expect(resume(take(knockout, "A")).current).toBe("B");
  },
);

test.each([
  [17459, "F0070", 5, 19600],
  [17460, "F0069", 13, 19661],
] as const)(
  "Cursed Blast %i resolves both knockouts before prizes and promotions, enabling only the opponent's Flip the Script",
  (id, slot, count, victim) => {
    const ready = cycle(
      start([17712, id, 629, 17626], { benchA: [3], B: [victim, 17626, 20639], benchB: [1, 2] }),
    );
    expect(hosts(ready, slot)).toEqual([]);
    const evolved = evolve(ready, id, 0, id === 17460);
    const mid = resume(invoke(evolved, slot));
    expect(mid.events.some((e) => e.type === "knockout")).toBe(false);
    expect(prompt(mid).options).toHaveLength(3);
    const trade = resume(target(mid, 0));
    expect(trade.players.A.active).toBeNull();
    expect(trade.players.B.active).toBeNull();
    expect(trade.events.find((e) => e.type === "damageCountersPlaced")).toMatchObject({ count });
    expect(trade.events.filter((e) => e.type === "knockout")).toHaveLength(2);
    expect(trade.pendingPrizes.map((p) => p.seat)).toEqual(["B", "A"]);
    const both = resume(take(resume(take(trade, "B")), "A"));
    expect(prompt(both, "B").kind).toBe("promote");
    const next = resume(promote(both, "B"));
    expect(prompt(next, "A").kind).toBe("promote");
    const self = resume(promote(next, "A"));
    expect(hosts(self, "F0091")).toEqual([]);
    const opp = pass(self);
    expect(hosts(opp, "F0091")).toEqual([0, 1]);
    const drew = resume(invoke(opp, "F0091", 1));
    expect(drew.players.B.hand.slice(-3)).toEqual(opp.players.B.deck.slice(0, 3));
    expect(hosts(drew, "F0091")).toEqual([]);
    expect(hosts(pass(drew), "F0091")).toEqual([]);
    expect(hosts(cycle(opp), "F0091")).toEqual([]);
    const one = resume(target(mid, 2));
    expect(one.players.B.bench[1]?.damageCounters).toBe(count);
    expect(one.pendingPrizes.map((p) => p.seat)).toEqual(["B"]);
  },
);

test("Duskull's 渡魂 only returns its own name and permits a miss without a discard target", () => {
  const opening = start([17712, 17712, 17712, 964, 16129, 16129, 17534], {
    tape: [permutation(46)],
  });
  const charged = attach(opening, 16129);
  const miss = resume(attack(cycle(charged), "E0246"));
  expect(miss.current).toBe("B");
  expect(miss.players.A.bench).toEqual([]);
  const paid = select(play(charged, 964), 17712, 17534);
  const ready = cycle(select(paid));
  const mid = resume(attack(ready, "E0246"));
  expect(prompt(mid)).toMatchObject({ zone: "discard", min: 1, max: 1 });
  reject(mid, [prompt(mid).candidates!.find((c) => c.print === 17534)!.searchRef]);
  const done = resume(select(mid, 17712));
  expect(done.players.A.bench).toHaveLength(1);
  expect(prints(done, done.players.A.discard)).toEqual([17534, 964]);
  expect(active(done, "B").damageCounters).toBe(0);
  expect(active(resume(attack(attach(ready, 16129), "D1765")), "B").damageCounters).toBe(3);
});

test("Dusclops and Dusknoir retain Energy through evolution, Shadow Bind overrides free retreat only for the next turn", () => {
  const one = attach(
    start([17712, 17459, 17460, 16129, 16129, 16129], { B: [19584, 18793], benchB: [1] }),
    16129,
  );
  const middle = evolve(cycle(one), 17459);
  expect(moves(middle)).toEqual([]);
  const two = attach(middle, 16129);
  expect(active(resume(attack(two, "D1766")), "B").damageCounters).toBe(5);
  const final = evolve(cycle(two), 17460);
  expect(moves(final)).toEqual([]);
  const trapped = resume(attack(attach(final, 16129), "E0234"));
  expect(active(trapped, "B").damageCounters).toBe(15);
  expect(queryEffectiveRetreat(trapped, active(trapped, "B"))).toBe(0);
  expect(actions(trapped).some((a) => a.kind === "retreat")).toBe(false);
  expect(actions(cycle(trapped))).toContainEqual({ kind: "retreat", bench: 0, discard: [] });
});

test.each([19661, 20705, 21482])(
  "Munkidori %i needs a live Darkness unit and moves exactly 1–3 counters before checking for a knockout",
  (id) => {
    const opening = start([id, 21958, 21958, 20668, 16129], {
      B: [17534, 16129, 16126, 19600, 17535],
      benchB: [3],
    });
    const powered = attach(opening, 21958);
    expect(hosts(powered, "F0004")).toEqual([]);
    expect(energyUnits(powered, active(powered))).toEqual([rainbow]);
    const theirTurn = pass(pass(attach(pass(powered), 16129)));
    const hurt = attack(attach(theirTurn, 16126), "D1792");
    expect(active(hurt).damageCounters).toBe(4);
    for (const special of [21958, 20668]) {
      const disabled = resume(attach(hurt, special));
      expect(energyUnits(disabled, active(disabled))).toEqual([[11], [11]]);
      expect(hosts(disabled, "F0004")).toEqual([]);
      expect(moves(disabled)).toEqual([]);
    }
    const from = resume(invoke(hurt, "F0004"));
    expect(prompt(from)).toMatchObject({ targetSeat: "A", reason: "counter_source" });
    const to = resume(target(from, 0));
    expect(prompt(to)).toMatchObject({ targetSeat: "B", reason: "counter_target" });
    const amount = resume(target(to, 1));
    expect(prompt(amount).options).toEqual([1, 2, 3]);
    for (const option of [0, 4]) invalid(amount, { kind: "choose_option", option });
    const ko = resume(answer(amount, "A", { kind: "choose_option", option: 3 }));
    expect(active(ko).damageCounters).toBe(1);
    expect(ko.players.B.bench).toEqual([]);
    expect(prints(ko, ko.players.B.discard)).toEqual([19600]);
    const after = resume(take(ko, "A"));
    expect(hosts(after, "F0004")).toEqual([]);
    const hit = resume(attack(attach(after, 16129), "E0013"));
    expect(active(hit, "B").damageCounters).toBe(6);
    expect(active(hit, "B").conditions.exclusive?.kind).toBe("confusion");
    const evolved = resume(evolve(hit, 17535));
    for (const o of outside) {
      const before = readMatch(hit, o);
      const after = readMatch(evolved, o);
      if (!("players" in before) || !("players" in after)) throw Error("unexpected verifier");
      expect(before.players.B.active).toMatchObject({
        statuses: ["confusion"],
        conditions: { exclusive: "confusion" },
      });
      expect(after.players.B.active).toMatchObject({
        statuses: [],
        conditions: { exclusive: null },
      });
    }
  },
);

test("Latias ex makes only friendly Basics retreat for free, loses its aura on leaving and resets its own attack lock on switching", () => {
  const aura = cycle(start([17534, 18793, 17535, 20727], { benchA: [1] }));
  expect(queryEffectiveRetreat(aura, active(aura))).toBe(0);
  expect(queryEffectiveRetreat(aura, active(aura, "B"))).toBe(3);
  const evolved = evolve(aura, 17535);
  expect(queryEffectiveRetreat(evolved, active(evolved))).toBe(1);
  const gone = resume(target(play(aura, 20727), 1));
  expect(queryEffectiveRetreat(gone, active(gone))).toBe(1);
  const first = attach(start([18793, 17534, 16129, 16129, 16126], { benchA: [1] }), 16129);
  const two = attach(cycle(first), 16129);
  expect(moves(two)).toEqual([]);
  const hit = resume(attack(attach(cycle(two), 16126), "E2116"));
  expect(active(hit, "B").damageCounters).toBe(20);
  const blocked = pass(hit);
  expect(moves(blocked)).toEqual([]);
  expect(moves(cycle(blocked))).toEqual(["E2116"]);
  const bench = resume(act(blocked, { kind: "retreat", bench: 0, discard: [] }));
  expect(bench.players.A.bench[0]?.id).toBe(active(first).id);
  expect(bench.modifiers.some((m) => m.kind === "cannot_attack")).toBe(false);
});

test("Bloodmoon Ursaluna ex gains its discount only after a prize is taken and cannot repeat Blood Moon on its next turn", () => {
  let s = start([19584, 17712, 17459, 16129, 16129, 16129, 16129], {
    B: [19584, 18793],
    benchA: [1],
    benchB: [1],
  });
  for (let i = 0; i < 3; i++) s = cycle(attach(s, 16129));
  const four = evolve(attach(s, 16129), 17459, 1);
  expect(moves(four)).toEqual([]);
  const due = resume(target(invoke(four, "F0070", 1), 1));
  expect(due.pendingPrizes.map((p) => p.seat)).toEqual(["B"]);
  const ready = resume(take(due, "B"));
  expect(moves(ready)).toEqual(["E0207"]);
  const hit = resume(attack(ready, "E0207"));
  expect(active(hit, "B").damageCounters).toBe(24);
  expect(moves(pass(hit))).toEqual([]);
  expect(moves(cycle(pass(hit)))).toEqual(["E0207"]);
});

test("Hawlucha can decline or tag up to two distinct opposing Benched Pokémon only when played from hand", () => {
  const setup = start([17534, 19844, 19844, 16424], {
    B: [19584, 17712, 18793],
    benchA: [1],
    benchB: [1, 2],
    tail: [19844],
    tape: [permutation(45)],
  });
  expect(setup.next.type).toBe("action");
  expect(hosts(setup, "F0023")).toEqual([]);
  const fromDeck = resume(select(play(setup, 16424), 19844));
  expect(fromDeck.next.type).toBe("action");
  expect(fromDeck.players.A.bench).toHaveLength(2);
  const mid = resume(act(fromDeck, { kind: "play", card: hand(fromDeck, "A", 19844) }));
  expect(prompt(mid)).toMatchObject({ total: 2, allowZero: true, maxPerTarget: 1 });
  invalid(mid, { kind: "allocate_counters", allocations: [2, 0] });
  for (const allocations of [
    [0, 0],
    [1, 0],
    [1, 1],
  ]) {
    const end = resume(answer(mid, "A", { kind: "allocate_counters", allocations }));
    expect(end.players.B.bench.map((e) => e.damageCounters)).toEqual(allocations);
    expect(active(end, "B").damageCounters).toBe(0);
  }
  const first = attach(start([19844, 21958, 16129, 16129], { B: [17534] }), 21958);
  const two = attach(cycle(first), 16129);
  expect(moves(two)).toEqual([]);
  expect(
    resume(attack(attach(cycle(two), 16129), "D1397")).pendingPrizes.map((p) => p.seat),
  ).toEqual(["A"]);
});

test("渡魂 can fill three open positions and leaves the other discards alone", () => {
  const before = attach(
    start([17712, 17712, 17712, 17712, 964, 964, 17534], {
      tape: [permutation(46), permutation(46)],
    }),
    16129,
  );
  const twice = select(play(before, 964), 17712, 17712);
  const rest = select(play(select(twice), 964), 17712, 17534);
  const choice = resume(attack(cycle(select(rest)), "E0246"));
  expect(prompt(choice)).toMatchObject({ min: 1, max: 3, zone: "discard" });
  expect(prompt(choice).options).toHaveLength(3);
  const done = resume(select(choice, 17712, 17712, 17712));
  expect(done.players.A.bench).toHaveLength(3);
  expect(prints(done, done.players.A.discard)).toEqual([964, 17534, 964]);
});

// Only the tests below need a Tool. It never enters the versioned package.
const tool = 90001;
const withTool = starter(
  readPackage(
    buildPackage(
      {
        version: "batch-b-tool",
        format: batch.format,
        presets: [],
        unresolvedCombinations: [],
        cards: [
          ...(JSON.parse(bytes.toString("utf8")) as { cards: unknown[] }).cards,
          {
            prints: [{ printId: tool }],
            definition: {
              gameplayId: "fixture-tool",
              definitionId: "fixture-tool",
              name: "测试道具",
              category: "trainer",
              subtype: "pokemon_tool",
              requires: "none",
              effect: [],
              hpBonus: 40,
              damageOut: 20,
              grantedAttacks: [{ id: "extra", name: "测试招式", cost: [], damage: 10 }],
            },
          },
        ],
      },
      sha256,
    ),
    sha256,
  ),
  19584,
);

test("Budew pays zero after the opening restriction. Only Items, including Candy, are barred for the following turn", () => {
  const first = withTool([19600], { B: [17534, 629, 17606, 16424, 21846, 19934, tool] });
  expect(moves(first)).toEqual([]);
  const ready = cycle(first);
  expect(active(ready).attachments).toEqual([]);
  const locked = resume(attack(ready, "E0737"));
  expect(active(locked, "B").damageCounters).toBe(1);
  expect(can(locked, 16424)).toBe(false);
  expect(can(locked, 21846)).toBe(true);
  expect(actions(locked).some((a) => a.kind === "evolve")).toBe(false);
  expect(actions(locked).map((a) => a.kind)).toEqual(expect.arrayContaining(["tool", "stadium"]));
  const forged = input(locked, "B", {
    type: "action",
    action: { kind: "trainer", cards: [hand(locked, "B", 16424)] },
  });
  expect(advanceMatch(locked, forged).status).toBe("rejected");
  const next = resume(cycle(locked));
  expect(can(next, 16424)).toBe(true);
  expect(actions(next).some((a) => a.kind === "evolve" && a.candy)).toBe(true);
});

const equip = (s: S) => act(s, { kind: "tool", target: 0, card: hand(s, s.current, tool) });
const tower = (s: S) => act(s, { kind: "stadium", card: hand(s, s.current, 19934) });
test("Jamming Tower suppresses both players' Tool HP, damage and attacks without freeing an occupied slot", () => {
  const opening = withTool([17534, tool, tool, 19934], { B: [17534, tool] });
  const before = pass(equip(pass(equip(opening))));
  const after = resume(tower(before));
  for (const seat of ["A", "B"] as const) {
    expect(queryEffectiveMaxHP(before, active(before, seat))).toBe(110);
    expect(queryEffectiveMaxHP(after, active(after, seat))).toBe(70);
    expect(attacks(before, active(before, seat)).some((a) => a.grant)).toBe(true);
    expect(attacks(after, active(after, seat)).some((a) => a.grant)).toBe(false);
    expect(active(after, seat).attachments).toEqual(active(before, seat).attachments);
  }
  expect(actions(after).some((a) => a.kind === "tool")).toBe(false);
  expect(queryAttackDamageModifiers(before, active(before), active(before, "B")).attacker).toBe(20);
  expect(queryAttackDamageModifiers(after, active(after), active(after, "B")).attacker).toBe(0);
});

test("Tower removes Tool HP immediately, before further actions, and awards the opponent a prize", () => {
  const first = attach(
    withTool([17534, 17535, 16126, 16129], { B: [17534, tool, 19934, 19584], benchB: [3] }),
    16126,
  );
  const ready = evolve(attach(pass(equip(pass(first))), 16129), 17535);
  const hit = attack(ready, "D1793");
  expect(active(hit, "B").damageCounters).toBe(7);
  const ko = resume(tower(hit));
  expect(ko.players.B.active).toBeNull();
  expect(ko.pendingPrizes.map((p) => p.seat)).toEqual(["A"]);
  const done = resume(promote(take(ko, "A"), "B"));
  expect(done.current).toBe("B");
  expect(prints(done, done.players.B.discard)).toEqual(expect.arrayContaining([17534, tool]));
});
