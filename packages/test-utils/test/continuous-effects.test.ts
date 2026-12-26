import { rulesPosition } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import {
  lookup,
  energyUnits,
  attacks,
  queryEffectiveAbilities,
  queryEffectiveMaxHP,
  queryAttackDamageModifiers,
  queryEffectiveRetreat,
  type AbilitySlotId,
} from "@open-poke-dojo/engine";
import { opening } from "../src/index.js";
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
  tool,
  use,
} from "./scenarios.js";

it("conditional energy uses current roles and the current form, with suppression taking precedence", () => {
  const c = config([30006, 30007, 212, 30001, 30002, 30002, 9632]);
  const rainbow = lookup(c.content, 30002).energyProfile!;
  rainbow.override = { when: "other_special_energy", units: [[11]] };
  lookup(c.content, 30001).energyProfile = {
    units: [[11]],
    override: {
      when: "stage2",
      units: [
        [2, 5],
        [2, 5],
      ],
    },
  };
  const one = attach(opening(c), 30002);
  expect(energyUnits(rulesPosition(one), active(one))).toEqual(rainbow.units);
  const two = cold(attach(cycle(one), 30002));
  expect(energyUnits(rulesPosition(two), active(two))).toEqual([[11], [11]]);
  const before = attach(cycle(evolve(two, 30007)), 30001);
  expect(energyUnits(rulesPosition(before), active(before))).toEqual([[11], [11], [11]]);
  const after = cold(evolve(before, 212));
  const units = [[11], [11], [2, 5], [2, 5]];
  expect(energyUnits(rulesPosition(after), active(after))).toEqual(units);
  const view = buildBattleViewEnvelope(
    after,
    { role: "spectator" },
    "online_matchmaking",
    () => "unused",
  ).view;
  expect(view.players.A.active).toMatchObject({ energyUnits: units });
  const end = cold(stadium(after, 9632));
  expect(energyUnits(rulesPosition(end), active(end))).toEqual([[11], [11], [11]]);
});

it("suppression switches off both players' tool text without detaching or freeing slots", () => {
  const c = config([30009, 31032, 31003, 30021, 11005], [30009, 31032]);
  const item = lookup(c.content, 31032);
  item.hpBonus = 40;
  item.damageOut = 30;
  item.grant = lookup(c.content, 11000).grant!;
  lookup(c.content, 31003).stadiumRule = "suppress_tools";
  const placed = pass(tool(pass(tool(opening(c), 31032)), 31032));
  const muted = cold(stadium(placed, 31003));
  const replaced = cold(stadium(cycle(muted), 11005));
  for (const s of [placed, muted, replaced]) {
    const { view } = buildBattleViewEnvelope(
      s,
      { role: "player", seat: "B" },
      "solo_mirror",
      () => "opaque",
    );
    for (const a of ["A", "B"] as const) {
      expect(view.players[a].active).toMatchObject({
        maxHp: s === muted ? 220 : 260,
        energyUnits: [],
      });
      const e = active(s, a);
      expect(e.attachments).toHaveLength(1);
      expect(queryEffectiveMaxHP(rulesPosition(s), e)).toBe(s === muted ? 220 : 260);
      expect(attacks(rulesPosition(s), e).some((x) => x.grant)).toBe(s !== muted);
      expect(queryEffectiveAbilities(rulesPosition(s), e).some((x) => x.attachment === 0)).toBe(
        s !== muted,
      );
    }
    expect(queryAttackDamageModifiers(rulesPosition(s), active(s), active(s, "B")).attacker).toBe(
      s === muted ? 0 : 30,
    );
    expect(actions(s).some((x) => x.kind === "tool")).toBe(false);
  }
});

it("free basic retreat follows an effective friendly ability and disappears on loss of source", () => {
  const c = config(
    [30006, 30007, 209, 30016],
    [209],
    [],
    [{ kind: "behavior", id: "verify.return_bench" }],
  );
  const source = lookup(c.content, 209);
  if (source.category !== "pokemon") throw Error("test source");
  source.abilities = [
    {
      id: "aura" as AbilitySlotId,
      name: "撤退",
      staticModifiers: [
        { kind: "retreat_free", scope: "own_board", target: { kind: "basic", value: true } },
      ],
    },
  ];
  const before = opening(c, [2]);
  expect(actions(before)).toContainEqual({ kind: "retreat", bench: 0, discard: [] });
  const evolved = evolve(cycle(before), 30007);
  expect(queryEffectiveRetreat(rulesPosition(evolved), active(evolved))).toBe(1);
  const after = cold(use(before));
  expect(queryEffectiveRetreat(rulesPosition(after), active(after))).toBe(1);
});

it("a seat-level Item ban covers Candy and alternate forms but leaves other subtypes playable", () => {
  const c = config(
    [30006, 30008, 212, 31003, 31032, 31036, 30016],
    [209],
    [],
    [
      {
        kind: "modifier",
        side: "self",
        modifier: {
          kind: "cannot_play_item",
          scope: "seat",
          value: 1,
          duration: "until_end_of_own_turn",
        },
      },
    ],
  );
  c.decks.A[13] = 13066;
  c.decks.A[14] = 881;
  const before = cycle(opening(c));
  const after = cold(use(before));
  expect(actions(after).map((x) => x.kind)).toEqual(
    expect.arrayContaining(["stadium", "tool", "trainer"]),
  );
  expect(actions(after).filter((x) => x.kind === "trainer")).toEqual([
    { kind: "trainer", cards: [ref(after, 31036)] },
  ]);
  expect(actions(after).some((x) => x.kind === "evolve" || x.kind === "play")).toBe(false);
  const next = cycle(act(after, { kind: "tool", card: ref(after, 31032), target: 0 }));
  expect(actions(next).some((x) => x.kind === "evolve")).toBe(true);
  expect(actions(next).some((x) => x.kind === "play")).toBe(true);
});

it("only discounts colorless symbols on the designated move, using the opponent's earned prizes", () => {
  const c = config([209, 30006, 5], [31030]);
  const d = lookup(c.content, 30006);
  if (d.category !== "pokemon") throw Error("test body");
  d.attacks = ["selected", "other"].map((id) => ({ id, name: id, cost: [5, 11], damage: 20 }));
  d.abilities = [
    {
      id: "discount" as AbilitySlotId,
      name: "减费",
      staticModifiers: [
        {
          kind: "reduce_colorless_cost",
          scope: "self",
          attackId: "selected",
          by: "opponent_taken_prizes",
          nonStacking: true,
        },
      ],
    },
  ];
  const s = attack(pass(opening(c, [1])), "lethal");
  const due = answer(s, { kind: "prize", slots: [2] });
  const before = cold(answer(due, { kind: "promote", bench: 0 }));
  const attacksFor = (energy: number) =>
    actions(attach(before, energy)).filter((x) => x.kind === "attack");
  expect(attacksFor(1)).toEqual([]);
  expect(attacksFor(5)).toEqual([{ kind: "attack", attack: "selected" }]);
});

it("evolving clears attack effects on the Pokémon, while an Item restriction stays with the player", () => {
  const c = config([31030], [30006, 30007, 30016]);
  const mon = lookup(c.content, 31030);
  if (mon.category !== "pokemon") throw Error("missing attacker");
  mon.attacks = [
    {
      id: "restrict",
      name: "限制",
      cost: [],
      damage: 0,
      a5Effect: [
        {
          kind: "modifier",
          side: "opponent",
          modifier: {
            kind: "cannot_retreat",
            scope: "entity",
            value: 1,
            duration: "until_end_of_opponent_next_turn",
          },
        },
        {
          kind: "modifier",
          side: "opponent",
          modifier: {
            kind: "cannot_play_item",
            scope: "seat",
            value: 1,
            duration: "until_end_of_opponent_next_turn",
          },
        },
      ],
    },
  ];
  const hit = cold(attack(cycle(opening(c)), "restrict"));
  expect(hit.modifiers.map((m) => m.kind)).toEqual(["cannot_retreat", "cannot_play_item"]);
  const evolved = cold(evolve(hit, 30007));
  expect(evolved.modifiers.map((m) => m.kind)).toEqual(["cannot_play_item"]);
  expect(actions(evolved).some((a) => a.kind === "trainer")).toBe(false);
  expect(actions(cycle(evolved)).some((a) => a.kind === "trainer")).toBe(true);
});
