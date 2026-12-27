import { expect, test } from "vitest";
import {
  Energy,
  board,
  isSelfKnockoutAbility,
  queryEffectiveAbilities,
  scriptId,
  type AbilitySlotDefinition,
  type CardDefinition,
  type CardScript,
  type EffectNode,
  type SeatId,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, duel, identity, slot } from "./duel.js";

type Game = ReturnType<typeof duel>;
const damp: CardScript = {
  id: "test.damp",
  benchSuppression: true,
  onQuerySuppression: ({ s, slot, params }) =>
    params?.both === true && isSelfKnockoutAbility(slot, s.behaviors),
};
const wet = { ...slot("damp"), script: { id: damp.id, params: { both: true } } };
const duck = basic("damp host", { attribute: Energy.Colorless, abilities: [wet], retreat: 0 });
const manual = (id: string, ...effect: EffectNode[]): AbilitySlotDefinition => ({
  id: id as AbilitySlotDefinition["id"],
  name: id,
  quota: "entity",
  activation: { trigger: "manual", effect },
});
const explode = { kind: "behavior", id: "knockout.source" } as const;
const bomb = manual("F0070", explode);
const curse = manual("F0069", explode);
const discharge = manual("discharge", {
  kind: "optional",
  nodes: [
    { kind: "conditional", condition: "has_hand", then: [{ kind: "sequence", nodes: [explode] }] },
  ],
});
const draw = manual("draw", { kind: "draw_cards", count: 1 });
const cactus: AbilitySlotDefinition = {
  id: "F0287" as AbilitySlotDefinition["id"],
  name: "response",
  knockoutCounters: 6,
};
const use = (ability: AbilitySlotDefinition, target = 0) =>
  ({ kind: "ability", target, slot: ability.id }) as const;
const pass = { kind: "pass" } as const;
const retreat = { kind: "retreat" as const, bench: 0, discard: [] };
function visible(g: Game, seat: SeatId, target: number) {
  const s = rulesPosition(g.s, g.scripts);
  return queryEffectiveAbilities(s, board(s.players[seat])[target]!).map((a) => a.id);
}
function item(id: string): CardDefinition {
  return {
    ...identity(id),
    category: "trainer",
    subtype: "item",
    requires: "none",
    effect: [{ kind: "behavior", id }],
  };
}

test.each(["A", "B"] as const)(
  "Damp on %s's Bench disables only self-KO abilities across both boards",
  (owner) => {
    const lead = basic("active", { abilities: [bomb, draw] });
    const reserve = basic("reserve", { abilities: [curse, discharge, cactus, slot("survive")] });
    const side = (seat: SeatId) => (seat === owner ? [lead, reserve, duck] : [lead, reserve]);
    const g = duel({
      A: side("A"),
      B: side("B"),
      bench: { A: owner === "A" ? [1, 2] : [1], B: owner === "B" ? [1, 2] : [1] },
      scripts: [damp],
    });
    for (const seat of ["A", "B"] as const) {
      expect(visible(g, seat, 0)).toEqual(["draw"]);
      expect(visible(g, seat, 1)).toEqual(["F0287", "survive"]);
      for (const action of [use(bomb), use(curse, 1), use(discharge, 1)]) {
        expect(g.actions()).not.toContainEqual(action);
        expect(g.rejected(action)).toBe("rejected");
      }
      g.act(use(draw));
      g.audit();
      g.act(pass);
    }
  },
);

test("active Damp follows the host to the Bench and ends immediately when it leaves play", () => {
  const remove: CardScript = {
    id: "test.remove",
    effectExecute({ s, seat, ops, result }) {
      const { blocked } = ops.board.leavePlay({ seat, id: s.players[seat].bench[0]!.id }, "hand");
      ops.flow.complete(result(Number(!blocked)));
    },
  };
  const user = basic("user", { abilities: [bomb] });
  const g = duel({
    A: [duck, user, item(remove.id)],
    B: [user],
    bench: { A: [1] },
    scripts: [damp, remove],
  });
  expect(g.rejected(use(bomb, 1))).toBe("rejected");
  expect(visible(g, "B", 0)).toEqual([]);
  g.act(retreat);
  expect(g.rejected(use(bomb))).toBe("rejected");
  g.audit();
  g.act({ kind: "trainer", cards: [g.hand(0)] });
  expect(visible(g, "B", 0)).toEqual([bomb.id]);
  expect(g.actions()).toContainEqual(use(bomb));
  g.act(use(bomb));
  expect(g.s.events.some((e) => e.type === "knockout" && e.seat === "A")).toBe(true);
  g.audit();
});

test.each(["gas", "basic_lock"])(
  "active %s disables Damp and loses suppression on retreat",
  (lock) => {
    const lead = basic("lock", { abilities: [slot(lock), bomb], retreat: 0 });
    const g = duel({
      A: [lead, basic("next")],
      B: [basic("rival"), duck],
      bench: { A: [1], B: [1] },
      scripts: [damp],
    });
    expect(visible(g, "B", 1)).toEqual([]);
    expect(g.actions()).toContainEqual(use(bomb));
    g.audit();
    g.act(retreat);
    expect(visible(g, "B", 1)).toEqual(["damp"]);
    expect(g.rejected(use(bomb, 1))).toBe("rejected");
    g.audit();
  },
);

test("a stadium can disable the source, restoring self-KO on both sides until it is discarded", () => {
  const tower: CardDefinition = {
    ...identity("tower"),
    category: "trainer",
    subtype: "stadium",
    requires: "none",
    effect: [],
    script: "w4.rocket-watchtower",
  };
  const remove: CardScript = {
    id: "test.remove-stadium",
    effectExecute({ ops, result }) {
      ops.flow.complete(result(Number(ops.board.discardStadium())));
    },
  };
  const lead = basic("lead", { abilities: [bomb] });
  const g = duel({
    A: [lead, tower, item(remove.id)],
    B: [lead, duck],
    bench: { B: [1] },
    scripts: [damp, remove],
  });
  expect(g.rejected(use(bomb))).toBe("rejected");
  g.act({ kind: "stadium", card: g.hand(0) });
  expect(g.actions()).toContainEqual(use(bomb));
  expect(visible(g, "B", 0)).toEqual([bomb.id]);
  g.audit();
  g.act({ kind: "trainer", cards: [g.hand(0)] });
  expect(visible(g, "B", 0)).toEqual([]);
  expect(g.rejected(use(bomb))).toBe("rejected");
  g.audit();
});

test("unmarked suppressors stay inactive on the Bench, even in a match with a Damp source", () => {
  const g = duel({
    A: [basic("box", { ruleTags: ["ex"], abilities: [draw, bomb] })],
    B: [
      basic("rival"),
      basic("locks", { abilities: [slot("gas"), slot("suppress_box"), slot("basic_lock")] }),
      duck,
    ],
    bench: { B: [1, 2] },
    scripts: [damp],
  });
  expect(g.actions()).toContainEqual(use(draw));
  expect(g.rejected(use(bomb))).toBe("rejected");
  g.audit();
});

test.each(["survive", "counter"])(
  "Damp does not break a real %s reaction to lethal damage",
  (mode) => {
    const target = basic("victim", {
      hp: 10,
      abilities: [mode === "survive" ? slot("survive") : cactus],
    });
    const g = duel({ A: [basic("lead"), duck], B: [target], bench: { A: [1] }, scripts: [damp] });
    g.act({ kind: "attack", attack: "hit" });
    if (mode === "survive") expect(g.s.events.some((e) => e.type === "survival")).toBe(true);
    else expect(g.s.players.A.active!.damageCounters).toBe(6);
    g.audit();
  },
);

test("self-KO uses the registered tactic, never names, incidental damage, or parameter strings", () => {
  const alias: CardScript = { id: "test.discharge", tactic: "self_knockout" };
  const g = duel({ A: [basic("a")], B: [basic("b")], scripts: [alias] });
  for (const a of [
    bomb,
    curse,
    discharge,
    slot(alias.id),
    manual("alias", { kind: "behavior", id: alias.id }),
  ])
    expect(isSelfKnockoutAbility(a, g.scripts)).toBe(true);
  for (const a of [
    cactus,
    slot("survive"),
    draw,
    manual("F0070", {
      kind: "behavior",
      id: "knockout.defender",
      params: { id: "knockout.source", kind: "behavior" },
    }),
  ])
    expect(isSelfKnockoutAbility(a, g.scripts)).toBe(false);
});

const mutual: CardScript = {
  id: "test.mutual",
  benchSuppression: true,
  onQuerySuppression: ({ seat, targetSeat, slot }) =>
    seat !== targetSeat && scriptId(slot.script) === "test.mutual",
};
const rival = (name: string, from?: string) =>
  basic(name, {
    abilities: [{ ...slot(name), script: mutual.id }],
    retreat: 0,
    ...(from ? { basic: false, evolvesFrom: from } : {}),
  });

test("mixed conflicts use form order, preserve it on swaps, and use activeSince for two Active hosts", () => {
  const g = duel({
    A: [basic("lead", { retreat: 0 }), rival("early")],
    B: [rival("late")],
    bench: { A: [1] },
    scripts: [mutual],
  });
  expect(visible(g, "A", 1)).toEqual(["early"]);
  expect(visible(g, "B", 0)).toEqual([]);
  const seq = g.s.players.A.bench[0]!.transitionSeq;
  g.act(retreat);
  expect(g.s.players.A.active!.transitionSeq).toBe(seq);
  expect(visible(g, "A", 0)).toEqual([]);
  expect(visible(g, "B", 0)).toEqual(["late"]);
  g.audit();
});

test("later evolution and devolution renew Bench precedence, including same-turn plays and seat ties", () => {
  const undo: CardScript = {
    id: "test.undo",
    effectExecute({ ops, result, seat, s }) {
      ops.flow.complete(
        result(Number(ops.board.devolve({ seat, id: s.players[seat].bench[0]!.id }))),
      );
    },
  };
  const g = duel({
    A: [basic("lead"), rival("early"), rival("evolved", "early"), item(undo.id)],
    B: [basic("other"), rival("later")],
    bench: { A: [1], B: [1] },
    scripts: [mutual, undo],
  });
  const first = g.s.players.A.bench[0]!.transitionSeq!;
  const second = g.s.players.B.bench[0]!.transitionSeq!;
  expect(first).toBeLessThan(second);
  expect(visible(g, "B", 1)).toEqual([]);
  g.act(pass);
  g.act(pass);
  g.act({ kind: "evolve", card: g.hand(0), target: 1 });
  const evolved = g.s.players.A.bench[0]!.transitionSeq!;
  expect(evolved).toBeGreaterThan(second);
  expect(visible(g, "A", 1)).toEqual([]);
  expect(visible(g, "B", 1)).toEqual(["later"]);
  g.audit();
  g.act({ kind: "trainer", cards: [g.hand(0)] });
  expect(g.s.players.A.bench[0]!.transitionSeq).toBeGreaterThan(evolved);
  expect(visible(g, "A", 1)).toEqual([]);
  g.audit();
  const tie = rulesPosition(structuredClone(g.s), g.scripts);
  tie.players.A.bench[0]!.transitionSeq = second;
  expect(queryEffectiveAbilities(tie, tie.players.B.bench[0]!)).toEqual([]);
  expect(queryEffectiveAbilities(tie, tie.players.A.bench[0]!)).toHaveLength(1);
});
