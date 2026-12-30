import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import {
  advanceMatch,
  checkAuditInvariants,
  lostOnLastOpponentTurn,
  remainingHP,
  top,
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
  evolve,
  pass,
  ref,
  use,
} from "./scenarios.js";

const wire = (s: S, seat: "A" | "B" = "A") =>
  buildBattleViewEnvelope(s, { role: "player", seat }, "online_matchmaking", () => "opaque");
function ability(
  c: ReturnType<typeof config>,
  id: string,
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
  const prepare = (id: string) => {
    const c = config(["cn:209", "cn:209"]);
    c.decks.A.splice(14, 3, id, "cn:2", "cn:3");
    ability(c, "cn:209", [{ kind: "look_top", count: 2 }]);
    return opening(c, [1]);
  };
  const before = prepare("cn:4");
  const mid = cold(invoke(before));
  const p = currentPrompt(mid);
  expect(wire(mid).prompt).toEqual(p);
  expect(wire(mid, "B").prompt).toBeNull();
  expect(wire(mid, "B")).toEqual(wire(invoke(prepare("cn:5")), "B"));
  expect(p.candidates?.map((c) => c.print)).toEqual(["cn:4", "cn:2"]);
  expect(p).toMatchObject({ min: 1, max: 1, allowZero: false });
  for (const seat of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const)
    expect(readMatch(mid, seat, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(invoke(prepare("cn:5")), seat, DEFAULT_RULE_SCRIPTS),
    );
  for (const cards of [[], [String(p.options[0]).replace(/-0$/, "-2")]])
    expect(
      advanceMatch(mid, command(mid, "A", { kind: "select_cards", cards }), DEFAULT_RULE_SCRIPTS)
        .status,
    ).toBe("rejected");
  const done = cold(answer(mid, { kind: "select_cards", cards: [String(p.options[1])] }));
  const { deck } = before.players.A;
  expect(done.players.A.hand.at(-1)).toBe(deck[1]);
  expect(done.players.A.deck).toEqual([...deck.slice(2), deck[0]]);
  expect(done.random).toEqual(before.random);
  expect(canUse(done)).toEqual([{ kind: "ability", target: 1, slot: "slot" }]);
  expect(canUse(cycle(done))).toHaveLength(2);
});
it("one top card still comes to hand and an empty deck disallows further looks", () => {
  const c = config(
    ["cn:209", "cn:209", "cn:30016"],
    ["cn:209"],
    [],
    [{ kind: "draw_cards", count: 45 }],
  );
  ability(c, "cn:209", [{ kind: "look_top", count: 2 }]);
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
  { kind: "behavior", id: "knockout.source" },
];
const take = (s: S) => answer(s, { kind: "prize", slots: [0] });
const promote = (s: S) => answer(s, { kind: "promote", bench: 0 });

it("both Active Pokémon leave together after the choice, both prizes precede next-player-first promotion", () => {
  const c = config(["cn:209", "cn:9100"], ["cn:209", "cn:9100"]);
  ability(c, "cn:209", blast);
  ability(
    c,
    "cn:9100",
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
  const c = config(["cn:209", "cn:9100", "cn:9100"], ["cn:31030"]);
  ability(
    c,
    "cn:9100",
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
  const prepare = (count: number, energy: string) => {
    const c = config(
      ["cn:209", "cn:9100", "cn:30016", energy],
      ["cn:209", "cn:9100"],
      [],
      [
        { kind: "select_target", side: "self", zone: "active" },
        { kind: "place_counter", count },
        { kind: "select_target", side: "opponent", zone: "active" },
        { kind: "place_counter", count: 4 },
      ],
    );
    ability(c, "cn:9100", [{ kind: "move_counters", max: 3 }], { requiresEnergy: 7 });
    const s = attach(opening(c, [1], [1]), energy, 1);
    expect(canUse(s)).toEqual([]);
    return target(target(use(s)));
  };
  expect(canUse(prepare(4, "cn:1"))).toEqual([]);
  const pickFrom = cold(invoke(prepare(4, "cn:30002"), 1));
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
      advanceMatch(
        amount,
        command(amount, "A", { kind: "choose_option", option }),
        DEFAULT_RULE_SCRIPTS,
      ).status,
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
  const few = target(target(invoke(prepare(1, "cn:30002"), 1)), 1);
  expect(currentPrompt(few).options).toEqual([1]);
  const done = cold(answer(few, { kind: "choose_option", option: 1 }));
  expect(active(done).damageCounters).toBe(0);
  expect(done.players.B.bench[0]?.damageCounters).toBe(1);
  expect(canUse(done)).toEqual([]);
});
function expiringHP(delayed: boolean, withBench = true) {
  const c = config(["cn:30006", "cn:9100"], ["cn:209", "cn:209"]);
  const host = lookup(c.content, "cn:30006");
  if (host.category !== "pokemon") throw Error("fixture");
  host.hp = 100;
  host.attacks = [
    {
      id: "temporary",
      name: "Temporary HP",
      cost: [],
      damage: 0,
      recoil: { user: 100 },
      preDamageEffect: [
        {
          kind: "modifier",
          side: "self",
          modifier: {
            kind: "max_hp",
            scope: "entity",
            duration: "until_end_of_opponent_next_turn",
            value: 20,
          },
        },
      ],
      ...(delayed ? { a5Effect: [{ kind: "behavior" as const, id: "knockout.at-end" }] } : {}),
    },
  ];
  ability(c, "cn:9100", [{ kind: "draw_cards", count: 3 }], { afterOpponentKnockout: true });
  const marked = cold(attack(cycle(opening(c, withBench ? [1] : [], [1])), "temporary"));
  expect(remainingHP(marked, active(marked))).toBe(20);
  return marked;
}

it.each([false, true])(
  "settles HP expiry before checkup with simultaneous delayed knockout = %s",
  (delayed) => {
    const marked = expiringHP(delayed);
    const pending = cold(pass(marked));
    const records = [{ victimSeat: "A", topCard: top(active(marked)), byAttackDamage: false }];
    if (delayed)
      records.push({ victimSeat: "B", topCard: top(active(marked, "B")), byAttackDamage: false });
    expect(pending.events.findLast((e) => e.type === "knockout")).toMatchObject({
      origin: "end_turn",
    });
    expect(pending.turnKnockouts).toEqual(records);
    expect(
      pending.events.some((e) => e.type === "window" && e.turn === marked.turn && e.window === "C"),
    ).toBe(false);
    const promoted = promote(delayed ? take(take(pending)) : take(pending));
    const next = cold(delayed ? promote(promoted) : promoted);
    expect(next.previousTurn).toEqual({ turn: marked.turn, seat: "B", knockouts: records });
    expect(
      next.events.filter((e) => e.type === "window" && e.turn === marked.turn && e.window === "C"),
    ).toHaveLength(1);
    expect(canUse(next)).toHaveLength(1);
    expect(lostOnLastOpponentTurn(next, "A", { byAttackDamage: true })).toBe(false);
    expect(lostOnLastOpponentTurn(next, "B")).toBe(false);
    const bad = structuredClone(next);
    bad.previousTurn!.knockouts = [];
    expect(checkAuditInvariants(bad, DEFAULT_RULE_SCRIPTS)).toContainEqual({
      code: "I05",
      detail: "previous turn",
    });
    // An event and summary that agree with each other can still disagree with the clock.
    const forged = bad.events.find((e) => e.type === "knockout")!;
    forged.origin = "checkup";
    expect(checkAuditInvariants(bad, DEFAULT_RULE_SCRIPTS)).toContainEqual({
      code: "I05",
      detail: "knockout phase",
    });
  },
);

it("does not run checkup when HP expiry ends the match", () => {
  const marked = expiringHP(false, false);
  const end = cold(take(pass(marked)));
  expect(end.result?.winner).toBe("B");
  expect(
    end.events.some((e) => e.type === "window" && e.turn === marked.turn && e.window === "C"),
  ).toBe(false);
});

it("excludes checkup knockouts from the previous opponent turn", () => {
  const c = config(
    ["cn:209", "cn:9100"],
    ["cn:9100", "cn:30016"],
    [],
    [{ kind: "condition", side: "opponent", spec: { kind: "poison", counters: 6 } }],
  );
  ability(
    c,
    "cn:9100",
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
    ["cn:9100", "cn:209", "cn:209", "cn:30016"],
    ["cn:9100", "cn:209", "cn:9100", "cn:209"],
    [],
    [{ kind: "search_deck", filter: "bench_basic", max: 1 }],
  );
  c.decks.A[14] = "cn:209";
  ability(
    c,
    "cn:209",
    [{ kind: "allocate_damage_counters", total: 2, perTarget: 1, optional: true }],
    {
      trigger: "hand_to_bench",
    },
  );
  const openingState = opening(c, [1], [1, 2, 3]);
  expect(canUse(openingState)).toEqual([]);
  const searched = use(openingState);
  const bench = answer(searched, {
    kind: "select_cards",
    cards: [String(currentPrompt(searched).options[0])],
  });
  expect(bench.next.type).toBe("action");
  expect(bench.players.A.bench).toHaveLength(2);
  const pending = cold(act(bench, { kind: "play", card: ref(bench, "cn:209") }));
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
      advanceMatch(
        pending,
        command(pending, "A", { kind: "allocate_counters", allocations }),
        DEFAULT_RULE_SCRIPTS,
      ).status,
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
  expect(act(noBench, { kind: "play", card: ref(noBench, "cn:209") }).next.type).toBe("action");
  const one = opening(c, [], [1]);
  expect(currentPrompt(act(one, { kind: "play", card: ref(one, "cn:209") })).total).toBe(1);
});

it("requires a payable hand cost and a nonempty deck for a manual draw, without staging the host", () => {
  const prepare = (energy: boolean, filtered: boolean, drain = false) => {
    const c = config(
      ["cn:209", "cn:30016", "cn:881", "cn:881", "cn:881", "cn:881", energy ? "cn:5" : "cn:9100"],
      ["cn:209"],
      [],
      [{ kind: "draw_cards", count: 46 }],
    );
    c.decks.A[13] = "cn:9100";
    ability(c, "cn:209", [
      { kind: "pay_discard_cost", count: 1, ...(filtered ? { filter: "energy" as const } : {}) },
      { kind: "draw_cards", count: 2 },
    ]);
    const s = opening(c);
    return drain ? use(s) : s;
  };
  expect(canUse(prepare(false, true))).toEqual([]);
  expect(canUse(prepare(true, true, true))).toEqual([]);
  const start = prepare(true, true);
  const pay = cold(invoke(start));
  expect(currentPrompt(pay).options).toEqual([ref(start, "cn:5")]);
  expect(
    advanceMatch(
      pay,
      command(pay, "A", { kind: "select_cards", cards: [ref(pay, "cn:881")] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  const done = cold(answer(pay, { kind: "select_cards", cards: [ref(pay, "cn:5")] }));
  expect(canUse(done)).toEqual([]);
  expect(done.players.A.discard).toEqual([start.players.A.hand[5]]);
  expect(done.players.A.hand.slice(-2)).toEqual(start.players.A.deck.slice(0, 2));
  expect(done.staging).toHaveLength(0);
  expect(done.events.some((e) => e.type === "trainerUsed")).toBe(false);
  expect(canUse(cycle(done))).toHaveLength(1);
  const any = prepare(false, false);
  expect(currentPrompt(invoke(any)).options).toHaveLength(any.players.A.hand.length);
});

it("assigns distinct basic Energy types one by one without consuming the turn attachment", () => {
  const c = config(["cn:209", "cn:9100"], ["cn:209"], [Array.from({ length: 44 }, (_, i) => i)]);
  c.decks.A.splice(14, 4, "cn:5", "cn:5", "cn:3", "cn:30002");
  ability(c, "cn:209", [
    { kind: "attach_deck_energy", max: 2, distinctAttributes: true },
    { kind: "shuffle_deck" },
  ]);
  const pending = cold(invoke(opening(c, [1])));
  const refs = currentPrompt(pending).options.map(String);
  expect(refs).toHaveLength(45);
  expect(
    advanceMatch(
      pending,
      command(pending, "A", { kind: "select_cards", cards: refs.slice(0, 2) }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  const first = cold(answer(pending, { kind: "select_cards", cards: [refs[0]!, refs[2]!] }));
  const second = cold(target(first, 1));
  for (const [state, energyPrint] of [
    [first, "cn:5"],
    [second, "cn:3"],
  ] as const) {
    expect(readMatch(state, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      promptMeta: { energyPrint },
    });
    for (const o of [
      { role: "player", seat: "B" },
      { role: "spectator" },
      { role: "public_replay" },
    ] as const)
      expect(readMatch(state, o, DEFAULT_RULE_SCRIPTS)).toMatchObject({
        prompt: null,
        promptMeta: null,
      });
  }
  const done = cold(target(second, 0));
  expect(done.players.A.bench[0]!.attachments[0]?.card).toBe(pending.players.A.deck[0]);
  expect(active(done).attachments[0]?.card).toBe(pending.players.A.deck[2]);
  expect(done.players.A.attached).toBe(false);
  expect(done.players.A.deckEpoch).toBe(2);
});

it("reveals only the top two to the controller, attaching any basic Energies and drawing all others", () => {
  const c = config(["cn:209", "cn:9100"]);
  c.decks.A.splice(14, 3, "cn:5", "cn:881", "cn:3");
  ability(c, "cn:209", [{ kind: "attach_deck_energy", max: 2, lookTop: 2 }]);
  const pending = invoke(opening(c, [1]));
  const p = currentPrompt(pending);
  expect(p.candidates?.map((x) => x.print)).toEqual(["cn:5", "cn:881"]);
  expect(p.options).toHaveLength(1);
  const both = cold(answer(pending, { kind: "select_cards", cards: [] }));
  expect(both.players.A.hand.slice(-2)).toEqual(pending.players.A.deck.slice(0, 2));
  const mid = cold(answer(pending, { kind: "select_cards", cards: p.options.map(String) }));
  const done = cold(target(mid, 1));
  expect(done.players.A.hand.at(-1)).toBe(pending.players.A.deck[1]);
  expect(done.players.A.deck).toEqual(pending.players.A.deck.slice(2));
  expect(done.players.A.deckEpoch).toBe(1);
  expect(readMatch(done, { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    players: { A: { hand: null } },
  });
});

it("ends the turn after a typed Energy search and shuffle, including a declined search", () => {
  for (const take of [true, false]) {
    const c = config(["cn:209"], ["cn:209"], [Array.from({ length: take ? 45 : 46 }, (_, i) => i)]);
    c.decks.A[14] = "cn:5";
    ability(
      c,
      "cn:209",
      [{ kind: "attach_deck_energy", max: 1, attribute: 5 }, { kind: "shuffle_deck" }],
      { endTurn: true },
    );
    const pending = invoke(opening(c));
    const choice = answer(pending, {
      kind: "select_cards",
      cards: take ? currentPrompt(pending).options.map(String) : [],
    });
    const done = cold(take ? target(choice) : choice);
    expect(done.current).toBe("B");
    expect(done.players.A.deckEpoch).toBe(2);
    expect(done.progress.ending).toBe("ability");
    expect(active(done).attachments).toHaveLength(Number(take));
  }
});

it("shuffles an entire benched host into the deck, with every Form and Attachment", () => {
  const c = config(
    ["cn:209", "cn:31029", "cn:12713", "cn:5", "cn:30021"],
    ["cn:209"],
    [Array.from({ length: 49 }, (_, i) => i)],
  );
  ability(c, "cn:12713", [{ kind: "return_pokemon", target: "source", destination: "deck" }], {
    position: "bench",
  });
  const ready = evolve(cycle(attach(opening(c, [1]), "cn:5", 1)), "cn:12713", 1);
  const before = act(ready, { kind: "tool", card: ref(ready, "cn:30021"), target: 1 });
  const host = before.players.A.bench[0]!;
  expect(canUse(before)).toHaveLength(1);
  const done = cold(invoke(before, 1));
  expect(done.players.A.bench).toEqual([]);
  expect(done.players.A.deck.slice(-4)).toEqual([
    ...host.layers.map((x) => x.card),
    ...host.attachments.map((x) => x.card),
  ]);
  expect(done.players.A.discard).toEqual([]);
  expect(done.players.A.deckEpoch).toBe(2);
});
it("shuffles an attacking host away at A5 and promotes only at the checkpoint", () => {
  const c = config(
    ["cn:209", "cn:9100", "cn:5"],
    ["cn:9100"],
    [Array.from({ length: 47 }, (_, i) => i)],
  );
  const d = lookup(c.content, "cn:209");
  if (d.category !== "pokemon") throw Error("host");
  d.attacks = [
    {
      id: "return",
      name: "回转",
      cost: [5],
      damage: 20,
      a5Effect: [{ kind: "return_pokemon", target: "source", destination: "deck" }],
    },
  ];
  const ready = cycle(attach(opening(c, [1]), "cn:5"));
  const mid = cold(attack(ready, "return"));
  expect(active(mid, "B").damageCounters).toBe(2);
  expect(mid.players.A.active).toBeNull();
  expect(mid.players.A.deck).toContain(active(ready).layers[0]!.card);
  expect(currentPrompt(mid)).toMatchObject({ kind: "promote", seat: "A" });
  expect(cold(answer(mid, { kind: "promote", bench: 0 })).current).toBe("B");
});
