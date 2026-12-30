import { rulesPosition, DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import {
  advanceMatch,
  lookup,
  energyUnits,
  handRefs,
  queryAttackDamageModifiers,
  queryEffectiveMaxHP,
  queryEffectiveAbilities,
  matchEnergy,
  type AbilitySlotId,
} from "@open-poke-dojo/engine";
import { command, currentPrompt, opening, permutation } from "../src/index.js";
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
  stadium,
  use,
} from "./scenarios.js";

const rainbow = [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]] as const;
const allUnits = () => [[...rainbow[0]]];
it("Capture searches after hand attachment, completes privately, and shuffles once", () => {
  const c = config(["cn:209", "cn:30001"], ["cn:209"], [permutation().slice(0, 45)]);
  c.decks.A[14] = "cn:9100";
  lookup(c.content, "cn:30001").energyProfile = { units: [[11]] };
  lookup(c.content, "cn:30001").script = "energy.capture";
  const before = opening(c);
  const pending = cold(attach(before, "cn:30001"));
  const prompt = currentPrompt(pending);
  expect(prompt).toMatchObject({ zone: "deck", min: 0, max: 1 });
  expect(pending.players.A.attached).toBe(true);
  const candidate = prompt.candidates!.find((x) => x.print === "cn:9100")!;
  const done = cold(answer(pending, { kind: "select_cards", cards: [candidate.searchRef] }));
  expect(done.players.A.bench).toHaveLength(1);
  expect(done.players.A.deckEpoch).toBe(before.players.A.deckEpoch + 1);
  expect(energyUnits(rulesPosition(done), active(done))).toEqual([[11]]);
});

it("Capture does not search a full Bench or when attached from discard", () => {
  const c = config(["cn:209", "cn:209", "cn:209", "cn:209", "cn:209", "cn:209", "cn:30001"]);
  // Five copies with the same name would be invalid; give the third through
  // sixth setup cards distinct Basic identities.
  c.decks.A.splice(2, 4, "cn:9100", "cn:30006", "cn:30009", "cn:31030");
  lookup(c.content, "cn:30001").energyProfile = { units: [[11]] };
  lookup(c.content, "cn:30001").script = "energy.capture";
  const before = opening(c, [1, 2, 3, 4, 5]);
  const attached = cold(attach(before, "cn:30001"));
  expect(attached.next.type).toBe("action");
  expect(attached.random).toEqual(before.random);
  const d = config(
    ["cn:209", "cn:30001", "cn:30016"],
    ["cn:209"],
    [],
    [{ kind: "move_hand", destination: "discard", count: "all" }],
  );
  lookup(d.content, "cn:30001").energyProfile = { units: [[11]] };
  lookup(d.content, "cn:30001").script = "energy.capture";
  const trainer = lookup(d.content, "cn:30016");
  if (trainer.category !== "trainer") throw Error("fixture");
  trainer.effect = [
    { kind: "pay_discard_cost", count: 1 },
    { kind: "behavior", id: "verify.attach_discard", params: { target: 0, index: 0 } },
  ];
  const s = use(opening(d));
  const result = cold(answer(s, { kind: "select_cards", cards: [ref(s, "cn:30001")] }));
  expect(result.next.type).toBe("action");
  expect(energyUnits(rulesPosition(result), active(result))).toEqual([[11]]);
});

it("Aurora requires a different hand card before attachment and remains only one flexible unit", () => {
  const c = config(["cn:209", "cn:30002"]);
  lookup(c.content, "cn:30002").energyProfile = { units: allUnits() };
  lookup(c.content, "cn:30002").script = "energy.aurora";
  const before = opening(c);
  const pending = cold(attach(before, "cn:30002"));
  expect(pending.players.A.attached).toBe(false);
  const p = currentPrompt(pending);
  expect(p).toMatchObject({ zone: "hand", min: 1, max: 1 });
  const source = ref(pending, "cn:30002");
  expect(p.options).not.toContain(source);
  expect(
    advanceMatch(
      pending,
      command(pending, "A", { kind: "select_cards", cards: [source] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  const paid = cold(answer(pending, { kind: "select_cards", cards: [String(p.options[0])] }));
  expect(paid.players.A.attached).toBe(true);
  expect(energyUnits(rulesPosition(paid), active(paid))).toEqual(allUnits());
  expect(matchEnergy([5, 2], energyUnits(rulesPosition(paid), active(paid)))).toBeNull();
  expect(matchEnergy([5], energyUnits(rulesPosition(paid), active(paid)))).not.toBeNull();
  expect(paid.players.A.hand.length).toBe(before.players.A.hand.length - 2);
});

it("Aurora cannot be hand-attached as the only card, but an effect from discard needs no hand payment", () => {
  const c = config(
    ["cn:209", "cn:30016"],
    ["cn:209"],
    [],
    [{ kind: "move_hand", destination: "discard", count: "all" }],
  );
  c.decks.A[14] = "cn:30002";
  lookup(c.content, "cn:30002").energyProfile = { units: allUnits() };
  lookup(c.content, "cn:30002").script = "energy.aurora";
  const s = cold(cycle(use(opening(c))));
  expect(s.players.A.hand.map((card) => s.instances[card]!.printId)).toEqual(["cn:30002"]);
  expect(actions(s).filter((a) => a.kind === "attach")).toEqual([]);
  const d = config(
    ["cn:209", "cn:30016", "cn:30002"],
    ["cn:209"],
    [],
    [
      { kind: "pay_discard_cost", count: 1 },
      { kind: "behavior", id: "verify.attach_discard", params: { target: 0, index: 0 } },
    ],
  );
  lookup(d.content, "cn:30002").energyProfile = { units: allUnits() };
  lookup(d.content, "cn:30002").script = "energy.aurora";
  const pending = use(opening(d));
  const done = cold(answer(pending, { kind: "select_cards", cards: [ref(pending, "cn:30002")] }));
  expect(energyUnits(rulesPosition(done), active(done))).toEqual(allUnits());
  expect(done.players.A.attached).toBe(false);
});

it("Attached-energy suppression does not waive Aurora's up-front cost, but blocks Capture's later search", () => {
  const c = config(["cn:209", "cn:30001", "cn:30002", "cn:9632"]);
  lookup(c.content, "cn:30001").energyProfile = { units: [[11]] };
  lookup(c.content, "cn:30001").script = "energy.capture";
  lookup(c.content, "cn:30002").energyProfile = { units: allUnits() };
  lookup(c.content, "cn:30002").script = "energy.aurora";
  const before = stadium(opening(c), "cn:9632");
  const cost = attach(before, "cn:30002");
  expect(currentPrompt(cost)).toMatchObject({ zone: "hand", min: 1 });
  const paid = cold(answer(cost, { kind: "select_cards", cards: [ref(cost, "cn:1")] }));
  expect(energyUnits(rulesPosition(paid), active(paid))).toEqual([[11]]);
  const captured = cold(attach(cycle(paid), "cn:30001"));
  expect(captured.next.type).toBe("action");
  expect(captured.random).toEqual(before.random);
});

it("Two simultaneous Aurora hand attachments reserve both sources and require two other cards", () => {
  const c = config(["cn:31007", "cn:30002", "cn:30002"]);
  lookup(c.content, "cn:30002").energyProfile = { units: allUnits() };
  lookup(c.content, "cn:30002").script = "energy.aurora";
  const before = opening(c);
  const refs = handRefs(before, "A");
  const cards = refs.filter(
    (_, i) => before.instances[before.players.A.hand[i]!]!.printId === "cn:30002",
  );
  const pending = cold(act(before, { kind: "attach_batch", cards, target: 0 }));
  const prompt = currentPrompt(pending);
  expect(prompt).toMatchObject({ zone: "hand", min: 2, max: 2 });
  expect(prompt.options).not.toContain(cards[0]);
  expect(prompt.options).not.toContain(cards[1]);
  const done = cold(
    answer(pending, { kind: "select_cards", cards: prompt.options.slice(0, 2).map(String) }),
  );
  expect(done.players.A.hand.length).toBe(before.players.A.hand.length - 4);
  expect(energyUnits(rulesPosition(done), active(done))).toEqual([...allUnits(), ...allUnits()]);
});

it("Powerful Colorless is restricted to Colorless hosts and opposing Active; Double Turbo still reduces", () => {
  const c = config(["cn:209", "cn:30001", "cn:9181", "cn:9632"], ["cn:209", "cn:9100"]);
  const source = lookup(c.content, "cn:209");
  if (source.category !== "pokemon") throw Error("fixture");
  source.attribute = 11;
  const powerful = lookup(c.content, "cn:30001");
  powerful.energyProfile = { units: [[11]], damageOutAttribute: 11, damageOutActiveOnly: true };
  powerful.damageOut = 20;
  const before = attach(opening(c, [], [1]), "cn:30001");
  expect(
    queryAttackDamageModifiers(rulesPosition(before), active(before), active(before, "B")).attacker,
  ).toBe(20);
  expect(
    queryAttackDamageModifiers(rulesPosition(before), active(before), before.players.B.bench[0]!)
      .attacker,
  ).toBe(0);
  const both = attach(cycle(before), "cn:9181");
  expect(
    queryAttackDamageModifiers(rulesPosition(both), active(both), active(both, "B")).attacker,
  ).toBe(0);
  expect(
    queryAttackDamageModifiers(rulesPosition(both), active(both), both.players.B.bench[0]!)
      .attacker,
  ).toBe(-20);
  const muted = cold(stadium(both, "cn:9632"));
  expect(energyUnits(rulesPosition(muted), active(muted))).toEqual([[11], [11]]);
  expect(
    queryAttackDamageModifiers(rulesPosition(muted), active(muted), muted.players.B.bench[0]!)
      .attacker,
  ).toBe(0);
});

it("Heat Fire grants only Fire hosts extra HP and loses the bonus during suppression", () => {
  const c = config(["cn:209", "cn:30001", "cn:9632"]);
  const source = lookup(c.content, "cn:209");
  if (source.category !== "pokemon") throw Error("fixture");
  source.attribute = 2;
  const heat = lookup(c.content, "cn:30001");
  heat.energyProfile = { units: [[2]], hpBonusAttribute: 2 };
  heat.hpBonus = 20;
  const attached = attach(opening(c), "cn:30001");
  expect(queryEffectiveMaxHP(rulesPosition(attached), active(attached))).toBe(source.hp + 20);
  expect(energyUnits(rulesPosition(attached), active(attached))).toEqual([[2]]);
  const muted = cold(stadium(attached, "cn:9632"));
  expect(queryEffectiveMaxHP(rulesPosition(muted), active(muted))).toBe(source.hp);
  expect(energyUnits(rulesPosition(muted), active(muted))).toEqual([[11]]);
});

it("Gift draws before Prizes only after lethal opposing attack damage", () => {
  const prepare = (damage: number) => {
    const c = config(["cn:209", "cn:30001"], ["cn:31030"]);
    lookup(c.content, "cn:30001").energyProfile = { units: [[11]] };
    lookup(c.content, "cn:30001").script = "energy.gift";
    const b = lookup(c.content, "cn:31030");
    if (b.category !== "pokemon") throw Error("fixture");
    b.attacks = [{ id: "test", name: "test", damage, cost: [] }];
    return pass(attach(opening(c), "cn:30001"));
  };
  const before = prepare(1000);
  const done = cold(attack(before, "test"));
  expect(done.players.A.active).toBeNull();
  expect(done.players.A.hand.length).toBe(7);
  expect(currentPrompt(done)).toMatchObject({ seat: "B", kind: "prize" });
  const safe = prepare(10);
  const nonlethal = cold(attack(safe, "test"));
  expect(nonlethal.players.A.active).not.toBeNull();
  expect(
    nonlethal.events
      .slice(safe.events.length)
      .filter((e) => e.type === "draw" && e.source === "effect"),
  ).toHaveLength(0);
});

it("Gift does not draw for direct knockout by attack effects or suppression", () => {
  const prepare = (suppression = false) => {
    const c = config(["cn:209", "cn:30001"], ["cn:31030", "cn:9632"]);
    lookup(c.content, "cn:30001").energyProfile = { units: [[11]] };
    lookup(c.content, "cn:30001").script = "energy.gift";
    const b = lookup(c.content, "cn:31030");
    if (b.category !== "pokemon") throw Error("fixture");
    b.attacks = suppression
      ? [{ id: "ko", name: "test", damage: 1000, cost: [] }]
      : [
          {
            id: "ko",
            name: "test",
            damage: 0,
            cost: [],
            a5Effect: [
              { kind: "select_target", side: "opponent", zone: "active" },
              { kind: "place_counter", count: 100 },
            ],
          },
        ];
    const s = pass(attach(opening(c), "cn:30001"));
    return suppression ? stadium(s, "cn:9632") : s;
  };
  const s = prepare();
  const target = attack(s, "ko");
  const done = cold(
    answer(target, { kind: "select_target", target: String(currentPrompt(target).options[0]) }),
  );
  expect(done.players.A.active).toBeNull();
  expect(done.players.A.hand).toEqual(s.players.A.hand);
  const muted = prepare(true);
  const suppressedKO = cold(attack(muted, "ko"));
  expect(suppressedKO.players.A.active).toBeNull();
  expect(suppressedKO.players.A.hand).toEqual(muted.players.A.hand);
});

it("Fusion Energy permits only Fusion hosts and prevents effects of opposing Pokémon abilities", () => {
  const c = config(["cn:209", "cn:9100", "cn:30002"], ["cn:31030"]);
  lookup(c.content, "cn:30002").energyProfile = {
    units: allUnits(),
    hostTrait: "fusion_strike",
    protectAbilities: true,
  };
  const a = lookup(c.content, "cn:209"),
    b = lookup(c.content, "cn:31030");
  if (a.category !== "pokemon" || b.category !== "pokemon") throw Error("fixture");
  a.ruleTags = ["fusion_strike"];
  a.abilities = [{ id: "own" as AbilitySlotId, name: "test", script: "embrace" }];
  b.abilities = [
    { id: "gas" as AbilitySlotId, name: "test", script: "gas" },
    {
      id: "counter" as AbilitySlotId,
      name: "test",
      quota: "entity",
      activation: {
        trigger: "manual",
        effect: [
          { kind: "select_target", side: "opponent", zone: "active" },
          { kind: "place_counter", count: 1 },
        ],
      },
    },
  ];
  const s = opening(c, [1]);
  expect(actions(s)).toContainEqual({ kind: "attach", card: ref(s, "cn:30002"), target: 0 });
  expect(actions(s)).not.toContainEqual({ kind: "attach", card: ref(s, "cn:30002"), target: 1 });
  expect(queryEffectiveAbilities(rulesPosition(s), active(s))).toHaveLength(0);
  const attached = pass(attach(s, "cn:30002"));
  expect(queryEffectiveAbilities(rulesPosition(attached), active(attached))).toHaveLength(1);
  const choose = act(attached, { kind: "ability", target: 0, slot: "counter" });
  const done = cold(
    answer(choose, { kind: "select_target", target: String(currentPrompt(choose).options[0]) }),
  );
  expect(active(done).damageCounters).toBe(0);
});

it("Fusion Energy's pre-attachment qualification persists under suppression; existing ineligible attachments are discarded on recovery", () => {
  const c = config(
    ["cn:30006", "cn:9100", "cn:30002", "cn:9632", "cn:30007"],
    ["cn:209", "cn:11005"],
  );
  lookup(c.content, "cn:30002").energyProfile = {
    units: allUnits(),
    hostTrait: "fusion_strike",
    protectAbilities: true,
  };
  const basic = lookup(c.content, "cn:30006");
  basic.ruleTags = ["fusion_strike"];
  const dormant = stadium(opening(c, [1]), "cn:9632");
  expect(actions(dormant)).not.toContainEqual({
    kind: "attach",
    card: ref(dormant, "cn:30002"),
    target: 1,
  });
  const attached = attach(dormant, "cn:30002");
  expect(energyUnits(rulesPosition(attached), active(attached))).toEqual([[11]]);
  const evolved = evolve(cycle(attached), "cn:30007");
  expect(active(evolved).attachments).toHaveLength(1);
  const resumed = cold(stadium(pass(evolved), "cn:11005"));
  expect(active(resumed).attachments).toHaveLength(0);
  expect(resumed.players.A.discard.map((card) => resumed.instances[card]!.printId)).toContain(
    "cn:30002",
  );
});
