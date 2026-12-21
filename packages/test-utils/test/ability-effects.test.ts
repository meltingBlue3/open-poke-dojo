import { expect, it } from "vitest";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import {
  advanceMatch,
  lookup,
  readMatch,
  type MatchState as S,
  type AbilitySlotDefinition,
  type AbilitySlotId,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { currentPrompt, opening, command } from "../src/index.js";
import {
  act,
  actions,
  active,
  answer,
  attack,
  attach,
  cold,
  config,
  cycle,
  pass,
  ref,
  use,
} from "./scenarios.js";

const wire = (s: S, seat: "A" | "B" = "A") =>
  buildBattleViewEnvelope(s, { role: "player", seat }, "online_matchmaking", () => "opaque");
function ability(
  c: ReturnType<typeof config>,
  id: number,
  effect: EffectNode[],
  fields: Partial<NonNullable<AbilitySlotDefinition["activation"]>> = {},
  quota: AbilitySlotDefinition["quota"] = "entity",
) {
  const d = lookup(c.content, id);
  if (d.category !== "pokemon") throw Error("expected a host");
  d.abilities = [
    {
      id: "slot" as AbilitySlotId,
      name: "测试",
      quota,
      activation: { trigger: "manual", effect, ...fields },
    },
  ];
}
const invoke = (s: S, target = 0) => act(s, { kind: "ability", target, slot: "slot" });
const canUse = (s: S) => actions(s).filter((a) => a.kind === "ability");
const target = (s: S, i = 0) =>
  answer(s, { kind: "select_target", target: String(currentPrompt(s).options[i]) });

it("looks only at the top cards, cannot select deeper and puts the remainder below an untouched deck", () => {
  const prepare = (id: number) => {
    const c = config([209, 209]);
    c.decks.A.splice(14, 3, id, 2, 3);
    ability(c, 209, [{ kind: "look_top", count: 2 }]);
    return opening(c, [1]);
  };
  const before = prepare(4);
  const mid = cold(invoke(before));
  const p = currentPrompt(mid);
  expect(wire(mid).prompt).toEqual(p);
  expect(wire(mid, "B").prompt).toBeNull();
  expect(wire(mid, "B")).toEqual(wire(invoke(prepare(5)), "B"));
  expect(p.candidates?.map((c) => c.print)).toEqual([4, 2]);
  expect(p).toMatchObject({ min: 1, max: 1, allowZero: false });
  for (const seat of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const)
    expect(readMatch(mid, seat)).toEqual(readMatch(invoke(prepare(5)), seat));
  for (const cards of [[], [String(p.options[0]).replace(/-0$/, "-2")]])
    expect(advanceMatch(mid, command(mid, "A", { kind: "select_cards", cards })).status).toBe(
      "rejected",
    );
  const done = cold(answer(mid, { kind: "select_cards", cards: [String(p.options[1])] }));
  const { deck } = before.players.A;
  expect(done.players.A.hand.at(-1)).toBe(deck[1]);
  expect(done.players.A.deck).toEqual([...deck.slice(2), deck[0]]);
  expect(done.random).toEqual(before.random);
  expect(canUse(done)).toEqual([{ kind: "ability", target: 1, slot: "slot" }]);
  expect(canUse(cycle(done))).toHaveLength(2);
});
it("one top card still comes to hand and an empty deck disallows further looks", () => {
  const c = config([209, 209, 30016], [209], [], [{ kind: "draw_cards", count: 45 }]);
  ability(c, 209, [{ kind: "look_top", count: 2 }]);
  const mid = invoke(use(opening(c, [1])));
  expect(currentPrompt(mid).options).toHaveLength(1);
  const done = cold(
    answer(mid, { kind: "select_cards", cards: currentPrompt(mid).options.map(String) }),
  );
  expect(done.players.A.deck).toHaveLength(0);
  expect(canUse(done)).toEqual([]);
});

const blast: EffectNode[] = [
  { kind: "select_target", side: "opponent", zone: "board" },
  { kind: "place_counter", count: 6 },
  { kind: "knock_out_source" },
];
const take = (s: S) => answer(s, { kind: "prize", slots: [0] });
const promote = (s: S) => answer(s, { kind: "promote", bench: 0 });

it("both Active Pokémon leave together after the choice, both prizes precede next-player-first promotion", () => {
  const c = config([209, 9100], [209, 9100]);
  ability(c, 209, blast);
  ability(
    c,
    9100,
    [{ kind: "draw_cards", count: 3 }],
    { afterOpponentKnockout: true },
    { group: "once" },
  );
  const pending = cold(invoke(opening(c, [1], [1])));
  expect(pending.events.filter((e) => e.type === "knockout")).toHaveLength(0);
  const knocked = cold(target(pending));
  expect(knocked.players.A.active).toBeNull();
  expect(knocked.players.B.active).toBeNull();
  expect(knocked.events.filter((e) => e.type === "knockout")).toHaveLength(2);
  expect(knocked.events.filter((e) => e.type === "damageCountersPlaced")).toHaveLength(1);
  expect(knocked.pendingPrizes.map((p) => p.seat).sort()).toEqual(["A", "B"]);
  const both = cold(take(take(knocked)));
  expect(currentPrompt(both)).toMatchObject({ kind: "promote", seat: "B" });
  const choice = cold(promote(both));
  expect(currentPrompt(choice)).toMatchObject({ kind: "promote", seat: "A" });
  const end = cold(promote(choice));
  expect(canUse(end)).toEqual([]);
  const opp = pass(end);
  expect(canUse(opp)).toHaveLength(1);
  expect(canUse(pass(opp))).toEqual([]);
});

it("an attack knockout enables only one use across the whole team, until the following turn", () => {
  const c = config([209, 9100, 9100], [31030]);
  ability(
    c,
    9100,
    [{ kind: "draw_cards", count: 3 }],
    { afterOpponentKnockout: true },
    { group: "shared" },
  );
  const before = opening(c, [1, 2]);
  expect(canUse(before)).toEqual([]);
  const s = promote(take(attack(pass(before), "lethal")));
  expect(canUse(s)).toHaveLength(2);
  const end = cold(invoke(s, 1));
  expect(end.players.A.hand.length - s.players.A.hand.length).toBe(3);
  expect(canUse(end)).toEqual([]);
  expect(canUse(cycle(end))).toEqual([]);
});

it("requires a live energy of the right type and moves a positive, bounded amount before the knockout check", () => {
  const prepare = (count: number, energy: number) => {
    const c = config(
      [209, 9100, 30016, energy],
      [209, 9100],
      [],
      [
        { kind: "select_target", side: "self", zone: "active" },
        { kind: "place_counter", count },
        { kind: "select_target", side: "opponent", zone: "active" },
        { kind: "place_counter", count: 4 },
      ],
    );
    ability(c, 9100, [{ kind: "move_counters", max: 3 }], { requiresEnergy: 7 });
    const s = attach(opening(c, [1], [1]), energy, 1);
    expect(canUse(s)).toEqual([]);
    return target(target(use(s)));
  };
  expect(canUse(prepare(4, 1))).toEqual([]);
  const pickFrom = cold(invoke(prepare(4, 30002), 1));
  expect(currentPrompt(pickFrom)).toMatchObject({
    kind: "select_target",
    targetSeat: "A",
    reason: "counter_source",
  });
  expect(wire(pickFrom).prompt).toEqual(currentPrompt(pickFrom));
  expect(currentPrompt(pickFrom).options).toHaveLength(1);
  const pickTo = cold(target(pickFrom));
  expect(currentPrompt(pickTo)).toMatchObject({ targetSeat: "B", reason: "counter_target" });
  const amount = cold(target(pickTo));
  expect(currentPrompt(amount)).toMatchObject({ options: [1, 2, 3], reason: "counter_count" });
  expect(active(amount).damageCounters).toBe(4);
  for (const option of [0, 4])
    expect(
      advanceMatch(amount, command(amount, "A", { kind: "choose_option", option })).status,
    ).toBe("rejected");
  const lethal = cold(answer(amount, { kind: "choose_option", option: 2 }));
  expect(wire(lethal, "B").recentEvents.find((e) => e.type === "damageCountersMoved")).toEqual({
    type: "damageCountersMoved",
    seat: "B",
    count: 2,
  });
  expect(active(lethal).damageCounters).toBe(2);
  expect(lethal.players.B.active).toBeNull();
  expect(lethal.pendingPrizes.map((p) => p.seat)).toEqual(["A"]);
  const few = target(target(invoke(prepare(1, 30002), 1)), 1);
  expect(currentPrompt(few).options).toEqual([1]);
  const done = cold(answer(few, { kind: "choose_option", option: 1 }));
  expect(active(done).damageCounters).toBe(0);
  expect(done.players.B.bench[0]?.damageCounters).toBe(1);
  expect(canUse(done)).toEqual([]);
});
it("excludes checkup knockouts from the previous opponent turn", () => {
  const c = config(
    [209, 9100],
    [9100, 30016],
    [],
    [{ kind: "condition", side: "opponent", spec: { kind: "poison", counters: 6 } }],
  );
  ability(
    c,
    9100,
    [{ kind: "draw_cards", count: 3 }],
    { afterOpponentKnockout: true },
    { group: "shared" },
  );
  const end = promote(take(pass(use(pass(opening(c, [1]))))));
  expect(end.events.some((e) => e.type === "knockout" && e.origin === "checkup")).toBe(true);
  expect(end.current).toBe("A");
  expect(canUse(end)).toEqual([]);
});

it("only hand-to-bench entry offers a bounded optional allocation, never placement or deck entry", () => {
  const c = config(
    [9100, 209, 209, 30016],
    [9100, 209, 9100, 209],
    [],
    [{ kind: "search_deck", filter: "bench_basic", max: 1 }],
  );
  c.decks.A[14] = 209;
  ability(c, 209, [{ kind: "allocate_damage_counters", total: 2, perTarget: 1, optional: true }], {
    trigger: "hand_to_bench",
  });
  const openingState = opening(c, [1], [1, 2, 3]);
  expect(canUse(openingState)).toEqual([]);
  const searched = use(openingState);
  const bench = answer(searched, {
    kind: "select_cards",
    cards: [String(currentPrompt(searched).options[0])],
  });
  expect(bench.next.type).toBe("action");
  expect(bench.players.A.bench).toHaveLength(2);
  const pending = cold(act(bench, { kind: "play", card: ref(bench, 209) }));
  expect(currentPrompt(pending)).toMatchObject({
    kind: "allocate_counters",
    total: 2,
    maxPerTarget: 1,
    allowZero: true,
  });
  expect(wire(pending).prompt).toEqual(currentPrompt(pending));
  for (const allocations of [
    [1, 1, 1],
    [2, 0, 0],
    [1, 0],
    [-1, 1, 1],
  ]) {
    expect(
      advanceMatch(pending, command(pending, "A", { kind: "allocate_counters", allocations }))
        .status,
    ).toBe("rejected");
  }
  for (const allocations of [
    [0, 0, 0],
    [0, 1, 0],
    [1, 0, 1],
  ]) {
    const complete = cold(answer(pending, { kind: "allocate_counters", allocations }));
    expect(complete.players.B.bench.map((e) => e.damageCounters)).toEqual(allocations);
    expect(active(complete, "B").damageCounters).toBe(0);
    expect(complete.next.type).toBe("action");
  }
  const noBench = opening(c);
  expect(act(noBench, { kind: "play", card: ref(noBench, 209) }).next.type).toBe("action");
  const one = opening(c, [], [1]);
  expect(currentPrompt(act(one, { kind: "play", card: ref(one, 209) })).total).toBe(1);
});
