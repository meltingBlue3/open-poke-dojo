import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import {
  lookup,
  checkInvariants,
  advanceMatch,
  type AttackSlotDefinition,
  type MatchState,
  type AbilitySlotId,
} from "@open-poke-dojo/engine";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { opening, currentPrompt, command } from "../src/index.js";
import {
  answer,
  attack,
  cold,
  config,
  cycle,
  pass,
  attach,
  actions,
  use,
  act,
} from "./scenarios.js";
const move = (fields: Partial<AttackSlotDefinition>): AttackSlotDefinition => ({
  name: "示例",
  id: "strike",
  cost: [],
  damage: 0,
  ...fields,
});
function fixture(fields: Partial<AttackSlotDefinition>, prize = "cn:2") {
  const c = config(["cn:30006", "cn:209", "cn:2", "cn:2", "cn:2", "cn:5"], ["cn:9100", "cn:209"]);
  const user = lookup(c.content, "cn:30006"),
    def = lookup(c.content, "cn:9100");
  if (user.category !== "pokemon" || def.category !== "pokemon") throw Error();
  user.attacks = [move(fields)];
  def.hp = 600;
  def.weakness = null;
  def.resistance = null;
  c.decks.A[7] = prize;
  return c;
}
function damage(s: MatchState) {
  const e = s.events.findLast((x) => x.type === "damage");
  if (e?.type !== "damage") throw Error();
  return e.trace;
}
const opts = (s: MatchState) => currentPrompt(s).options.map(String);
const choose = (s: MatchState, ...cards: string[]) => answer(s, { kind: "select_cards", cards });
it("reveals only the chosen Prize to both seats and spectators and cannot select it again", () => {
  const c = fixture({
    damage: 10,
    preDamageEffect: [{ kind: "behavior", id: "resource.reveal_prize", params: { attribute: 2 } }],
    preDamageCount: { step: 0, per: 50 },
  });
  const first = cold(attack(cycle(opening(c)), "strike"));
  expect(currentPrompt(first).candidates).toBeUndefined();
  const s = cold(answer(first, { kind: "choose_option", option: 0 }));
  expect(damage(s).D1).toBe(60);
  for (const o of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "player", seat: "A" },
  ] as const)
    expect(
      buildBattleViewEnvelope(s, o, "solo_mirror", () => "opaque").view.players.A.faceUpPrizes,
    ).toEqual(["cn:2", null, null, null, null, null]);
  const next = attack(pass(s), "strike");
  expect(currentPrompt(next).options).toEqual([1, 2, 3, 4, 5]);
  expect(
    advanceMatch(
      next,
      command(next, "A", { kind: "choose_option", option: 0 }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  let done = cold(answer(next, { kind: "choose_option", option: 1 }));
  expect(damage(done).D1).toBe(10);
  for (let i = 2; i < 6; i++)
    done = cold(answer(attack(pass(done), "strike"), { kind: "choose_option", option: i }));
  const all = cold(attack(pass(done), "strike"));
  expect(damage(all).D1).toBe(10);
});
it("discards an arbitrary number of actual Fire cards in hand, including zero", () => {
  const c = fixture({
    preDamageEffect: [
      { kind: "behavior", id: "resource.discard_hand_energy", params: { attribute: 2 } },
    ],
    preDamageCount: { step: 0, per: 50 },
  });
  const s = attack(cycle(opening(c)), "strike");
  expect(currentPrompt(s).candidates?.map((x) => x.print)).toEqual(["cn:2", "cn:2", "cn:2"]);
  expect(cold(choose(s)).players.B.active!.damageCounters).toBe(0);
  const done = cold(choose(s, ...opts(s).slice(0, 2)));
  expect(done.players.A.discard).toHaveLength(2);
  expect(damage(done).D1).toBe(100);
});
it("counts physical Energy cards across hosts before moving selected cards to the Lost Zone", () => {
  const c = fixture({
    preDamageEffect: [
      { kind: "behavior", id: "resource.lost_board_energy", params: { attribute: 2 } },
    ],
    preDamageCount: { step: 0, per: 50, removeAfter: "lost_zone" },
  });
  const fire = lookup(c.content, "cn:2");
  fire.energyProfile = { units: [[2], [2]] };
  fire.damageOut = 20;
  const s = attack(attach(cycle(attach(opening(c, [1]), "cn:2", 1)), "cn:2"), "strike");
  expect(currentPrompt(s).candidates?.map((x) => x.host)).toEqual([0, 1]);
  const done = cold(choose(s, ...opts(s)));
  expect(done.players.A.lostZone).toHaveLength(2);
  expect(done.players.A.discard).toHaveLength(0);
  expect(damage(done)).toMatchObject({ D1: 100, D6: 120 });
  expect(checkInvariants(done, DEFAULT_RULE_SCRIPTS)).toEqual([]);
});
it("discards a non-energy prize without claiming it, or attaches the chosen Energy to the selected host", () => {
  for (const print of ["cn:2", "cn:209"]) {
    const c = fixture(
      { powerKind: "gx", a5Effect: [{ kind: "behavior", id: "prize.energy" }] },
      print,
    );
    const pending = cold(attack(cycle(opening(c, [1])), "strike"));
    let s = cold(answer(pending, { kind: "choose_option", option: 0 }));
    if (print === "cn:2") {
      expect(currentPrompt(s).reason).toBe("burst_energy_target");
      s = cold(answer(s, { kind: "select_target", target: opts(s)[1]! }));
      expect(s.players.A.bench[0]!.attachments).toHaveLength(1);
    } else expect(s.players.A.discard.map((x) => s.instances[x]!.printId)).toEqual(["cn:209"]);
    expect(s.players.A.prizes[0]!.card).toBeNull();
    expect(s.players.A.gxUsed).toBe(true);
    expect(s.events.some((x) => x.type === "prize")).toBe(false);
    expect(s.events.some((x) => x.type === "prizeDiscarded")).toBe(true);
  }
});
it("applies the target’s own damage reduction to a bench hit, then discards only the attacker’s Energy", () => {
  const c = fixture({
    damage: 160,
    targets: { zone: "any_opponent" },
    a5Effect: [{ kind: "discard_attached_energy", target: "active", count: "all" }],
  });
  const target = lookup(c.content, "cn:209");
  if (target.category !== "pokemon") throw Error();
  target.hp = 400;
  target.abilities = [
    {
      id: "wool" as AbilitySlotId,
      name: "柔软羊毛",
      staticModifiers: [
        { kind: "damage_in", scope: "self", delta: -30, opponentAttackOnly: false },
      ],
    },
  ];
  const s = attack(cycle(attach(opening(c, [], [1]), "cn:2")), "strike");
  const done = cold(answer(s, { kind: "select_target", target: opts(s)[1]! }));
  expect(damage(done).D6).toBe(130);
  expect(done.players.A.active!.attachments).toHaveLength(0);
});
it("reduces printed cost when an Ultra Beast is anywhere on the opposing board", () => {
  const c = fixture({
    cost: [3, 3, 11],
    alternateCost: { when: "opponent_trait" as const, trait: "ultra_beast", cost: [11] },
  });
  lookup(c.content, "cn:209").ruleTags = ["ultra_beast"];
  for (const bench of [[], [1]]) {
    const s = cycle(attach(opening(c, [], bench), "cn:2"));
    expect(actions(s).some((a) => a.kind === "attack")).toBe(!!bench.length);
  }
});
it("returns a revealed Supporter on top without shuffling; the next natural draw is that same card", () => {
  const c = fixture({
    a5Effect: [
      { kind: "recover_discard", filters: ["supporter"], max: 1, destination: "deck_top" },
    ],
  });
  // Use a real Supporter so it must be recovered from the discard, not from the hand or deck.
  c.decks.A[2] = "cn:31036";
  const supp = lookup(c.content, "cn:31036");
  if (supp.category !== "trainer") throw Error();
  supp.effect = [];
  supp.requires = "none";
  let s = cycle(opening(c));
  const slot = s.players.A.hand.findIndex((id) => s.instances[id]!.printId === "cn:31036");
  const hand = s.players.A.hand[slot]!;
  s = use(s, "cn:31036");
  const mid = attack(s, "strike");
  const end = cold(choose(mid, opts(mid)[0]!));
  expect(end.players.A.deck[0]).toBe(hand);
  expect(pass(end).players.A.hand).toContain(hand);
});
it("an unrestricted up-to-two search requires at least one and does not reveal the choice", () => {
  const c = fixture({
    a5Effect: [{ kind: "search_deck", upTo: true, max: 2 }, { kind: "shuffle_deck" }],
  });
  const s = attack(cycle(opening(c)), "strike");
  const count = s.players.A.deck.length - 1;
  expect(currentPrompt(s)).toMatchObject({ min: 1, max: 2 });
  expect(
    advanceMatch(s, command(s, "A", { kind: "select_cards", cards: [] }), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("rejected");
  // Check the valid selection through a new opening with a deterministic post-selection shuffle.
  if (c.random.version !== "scripted-tape-v1") throw Error();
  c.random.tape.push(Array.from({ length: count }, (_, i) => i));
  const mid = attack(cycle(opening(c)), "strike");
  const done = cold(choose(mid, opts(mid)[0]!));
  expect(done.events.some((x) => x.type === "cardsRevealed")).toBe(false);
});
it("heals exactly two distinct chosen Benched Pokémon after damage has settled", () => {
  const c = fixture({ a5Effect: [{ kind: "heal", target: "bench", amount: "all", count: 2 }] });
  c.decks.A[2] = "cn:9100";
  c.decks.A[3] = "cn:30003";
  const opp = lookup(c.content, "cn:9100");
  if (opp.category !== "pokemon") throw Error();
  opp.attacks = [move({ id: "spread", damage: 0, targets: { benchDamage: 20 } })];
  let s = pass(opening(c, [1, 2, 3]));
  const mid = attack(s, "spread");
  s = answer(mid, { kind: "select_target", target: opts(mid)[0]! });
  const heal = attack(s, "strike");
  expect(currentPrompt(heal)).toMatchObject({ zone: "bench", min: 2, max: 2 });
  expect(heal.players.A.bench[0]!.damageCounters).toBe(2);
  const done = cold(choose(heal, ...opts(heal).slice(0, 2)));
  expect(done.players.A.bench.map((x) => x.damageCounters)).toEqual([0, 0, 0]);
});
it("Stellar Wish reveals at most one Trainer, shuffles the remainder and puts the active source to sleep", () => {
  const c = fixture({});
  const jirachi = lookup(c.content, "cn:30006");
  if (jirachi.category !== "pokemon" || c.random.version !== "scripted-tape-v1") throw Error();
  jirachi.abilities = [
    {
      id: "wish" as AbilitySlotId,
      name: "许愿星",
      quota: "entity",
      activation: {
        trigger: "manual",
        position: "active",
        effect: [
          { kind: "look_top", count: 5, filter: "trainer", remainderDestination: "deck_shuffle" },
          { kind: "condition", side: "self", spec: { kind: "sleep" } },
        ],
      },
    },
  ];
  c.decks.A[15] = "cn:30016";
  const ready = opening(c);
  c.random.tape.push(Array.from({ length: ready.players.A.deck.length - 1 }, (_, i) => i));
  const mid = act(opening(c), { kind: "ability", target: 0, slot: "wish" });
  expect(currentPrompt(mid)).toMatchObject({ filterDesc: "look_trainer" });
  expect(currentPrompt(mid).candidates).toHaveLength(5);
  expect(opts(mid)).toHaveLength(1);
  const done = cold(choose(mid, opts(mid)[0]!));
  expect(done.players.A.active!.conditions.exclusive?.kind).toBe("sleep");
  expect(actions(done).some((x) => x.kind === "ability")).toBe(false);
  expect(done.events.flatMap((x) => (x.type === "cardsRevealed" ? x.cards : []))).toHaveLength(1);
});
it("counts a discarded Prize toward the opponent's revenge damage without treating it as a prize pick", () => {
  const c = fixture(
    { powerKind: "gx", a5Effect: [{ kind: "behavior", id: "prize.energy" }] },
    "cn:30016",
  );
  const d = lookup(c.content, "cn:9100");
  if (d.category !== "pokemon") throw Error();
  d.attacks = [
    move({
      id: "revenge",
      damage: 120,
      damageExpr: { kind: "mul", factor: 30, expr: { kind: "taken_prizes", scope: "opponent" } },
    }),
  ];
  const gx = cold(
    answer(attack(cycle(opening(c, [1])), "strike"), { kind: "choose_option", option: 0 }),
  );
  expect(damage(cold(attack(gx, "revenge"))).D1).toBe(150);
});
it("Energy Drive adds both active Pokémon's effective units while ignoring both weakness and resistance", () => {
  const c = fixture({
    damageExpr: {
      kind: "mul",
      factor: 20,
      expr: { kind: "attached_energy_units", scope: "both_active" },
    },
    ignore: { weakness: true, resistance: true },
  });
  const opponent = lookup(c.content, "cn:9100"),
    user = lookup(c.content, "cn:30006");
  if (user.category !== "pokemon" || opponent.category !== "pokemon") throw Error();
  opponent.weakness = { attribute: user.attribute, factor: 2 };
  opponent.resistance = { attribute: user.attribute, amount: 30 };
  lookup(c.content, "cn:2").energyProfile = { units: [[2], [2]] };
  const both = pass(attach(pass(attach(opening(c), "cn:2")), "cn:1"));
  expect(damage(cold(attack(both, "strike")))).toMatchObject({
    D1: 60,
    D3: null,
    D4: null,
    D6: 60,
  });
});
