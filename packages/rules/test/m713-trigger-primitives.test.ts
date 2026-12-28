import { expect, test } from "vitest";
import {
  advanceMatch,
  canonical,
  Energy,
  matchesCardPredicate,
  readMatch,
  restoreMatch,
  type CardDefinition,
  type CardScript,
  type Decision,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { staticModifier } from "../../cards/src/package/schema-primitives.js";
import { basic, duel, identity, observers, slot } from "./duel.js";

type Game = ReturnType<typeof duel>;
const energy = {
  ...identity("test psychic energy"),
  category: "energy",
  basic: true,
  provides: [Energy.Psychic],
} satisfies CardDefinition;
const item = (
  name: string,
  effect: EffectNode[],
  subtype: "item" | "supporter" | "stadium" | "pokemon_tool" = "item",
): CardDefinition => ({
  ...identity(name),
  category: "trainer",
  subtype,
  requires: "none",
  effect,
});
const poison: EffectNode = { kind: "condition", side: "self", spec: { kind: "poison" } };
const swap: EffectNode = { kind: "switch_active", side: "self", target: "active" };
const dummy = basic("target", { hp: 500, retreat: 0 });
function hand(g: Game, d: CardDefinition) {
  const p = g.s.players[g.s.current];
  const i = p.hand.findIndex(
    (c) => g.config.content.prints[g.s.instances[c]!.printId]!.gameplayId === d.gameplayId,
  );
  expect(i).toBeGreaterThanOrEqual(0);
  return g.hand(i);
}
const play = (g: Game, d: CardDefinition) => g.act({ kind: "trainer", cards: [hand(g, d)] });
function target(g: Game, i = 0) {
  g.decide(g.s.current, {
    kind: "select_target",
    target: String(g.prompt(g.s.current).options[i]),
  });
}
function coldChoice(g: Game, decision: Decision) {
  const s = g.s;
  g.audit();
  const restored = restoreMatch(JSON.parse(JSON.stringify(s)), g.config, g.scripts);
  expect(restored.status).toBe("restored");
  if (restored.status !== "restored") throw Error("restore failed");
  if (s.next.type !== "decision") throw Error("expected decision");
  const seat = s.next.group.prompts[0]!.seat;
  const input = {
    commandId: "d" + s.commitVersion,
    actorSeat: seat,
    expectedPromptGeneration: s.observerPromptSeq[seat],
    payload: { type: "decision", decision } as const,
  };
  const cold = advanceMatch(restored.state, input, g.scripts);
  expect(cold.status).toBe("candidate");
  g.decide(seat, decision);
  if (cold.status !== "candidate") throw Error("cold continuation rejected");
  expect(canonical(cold.state)).toBe(canonical(g.s));
  for (const observer of observers)
    expect(readMatch(cold.state, observer, g.scripts)).toEqual(readMatch(g.s, observer, g.scripts));
  g.audit();
}

test("hasEnergy checks current attachment roles; Stadium cures on attach and stops blocking after detach", () => {
  const field: CardDefinition = {
    ...item("test field", [], "stadium"),
    staticModifiers: [
      {
        kind: "immune_conditions",
        scope: "both_boards",
        target: { kind: "hasEnergy", value: true },
        conditions: ["poison"],
        cureExisting: true,
      },
    ],
  };
  expect(staticModifier.safeParse(field.staticModifiers![0]).success).toBe(true);
  expect(
    matchesCardPredicate(
      dummy,
      { kind: "hasEnergy", value: true },
      {
        damageCounters: 0,
        attachments: [{ role: "special_energy" }],
      },
    ),
  ).toBe(true);
  const infect = item("infect", [poison]);
  const strip = item("strip and infect", [
    { kind: "discard_attached_energy", target: "active", count: "all" },
    poison,
  ]);
  const tool = item("tool", [], "pokemon_tool");
  const g = duel({ A: [dummy, field, infect, strip, energy, tool], B: [dummy] });
  g.act({ kind: "stadium", card: hand(g, field) });
  play(g, infect);
  expect(g.s.players.A.active!.conditions.poison).not.toBeNull();
  g.act({ kind: "tool", card: hand(g, tool), target: 0 });
  expect(g.s.players.A.active!.conditions.poison).not.toBeNull();
  g.act({ kind: "attach", card: hand(g, energy), target: 0 });
  expect(g.s.players.A.active!.conditions.poison).toBeNull();
  play(g, strip);
  expect(g.s.players.A.active!.conditions.poison).not.toBeNull();
  g.audit();
});

const monitor: CardScript = {
  id: "test.observe-hand-energy",
  didAttachFromHand({ seat, targetSeat, target, trigger }) {
    if (
      seat !== targetSeat &&
      target.attachments.some((a) => a.card === trigger.card && a.role.endsWith("energy"))
    )
      return { kind: "host_counters", count: 2, source: "ability" };
  },
};
test.each(["normal", "suppressed", "protected"] as const)(
  "opposing effective observer copies respect suppression and ability protection (%s)",
  (mode) => {
    const watcher = basic("watcher", { abilities: [slot(monitor.id)] });
    const host = basic("attaching host", {
      hp: 500,
      abilities: mode === "suppressed" ? [slot("gas")] : [],
    });
    const chosen: CardDefinition =
      mode === "protected"
        ? {
            ...identity("protected"),
            category: "energy",
            basic: false,
            energyProfile: { units: [[Energy.Psychic]], protectAbilities: true },
          }
        : energy;
    const g = duel({
      A: [host, chosen],
      B: [watcher, watcher],
      bench: { B: [1] },
      scripts: [monitor],
    });
    g.act({ kind: "attach", card: hand(g, chosen), target: 0 });
    expect(g.s.players.A.active!.damageCounters).toBe(mode === "normal" ? 4 : 0);
    g.audit();
  },
);
test("observer ignores tool and deck attachments", () => {
  const watcher = basic("watcher", { abilities: [slot(monitor.id)] });
  const tool = item("tool", [], "pokemon_tool");
  const fetch = item("fetch", [{ kind: "attach_deck_energy", max: 1, anyEnergy: true }]);
  const g = duel({ A: [dummy, tool, fetch], B: [watcher], scripts: [monitor] });
  g.act({ kind: "tool", card: hand(g, tool), target: 0 });
  play(g, fetch);
  g.decide("A", { kind: "select_cards", cards: [String(g.prompt("A").options[0])] });
  if (g.s.next.type === "decision") target(g);
  expect(g.s.players.A.active!.damageCounters).toBe(0);
  g.audit();
});

const mover: CardScript = {
  id: "test.deferred-entry",
  didMoveToActive: () => ({
    kind: "effects",
    nodes: [{ kind: "optional", nodes: [{ kind: "draw_cards", count: 2 }] }],
  }),
};
const moving = basic("moving", { hp: 500, retreat: 0, abilities: [slot(mover.id, "entity")] });
test.each([0, 1])(
  "own-turn swap waits for trainer disposal and spends the quota only on acceptance (option=%s)",
  (option) => {
    const switchDraw = item(
      "switch and draw",
      [swap, { kind: "draw_cards", count: 1 }],
      "supporter",
    );
    const switchItem = item("repeat switch", [swap]);
    const g = duel({
      A: [dummy, moving, switchDraw, switchItem, switchItem, switchItem],
      B: [dummy],
      bench: { A: [1] },
      scripts: [mover],
    });
    g.act({ kind: "pass" });
    g.act({ kind: "pass" });
    const deck = g.s.players.A.deck.length;
    play(g, switchDraw);
    target(g);
    expect(g.s.players.A.deck.length).toBe(deck - 1);
    expect(
      g.s.players.A.discard.some(
        (c) =>
          g.config.content.prints[g.s.instances[c]!.printId]!.gameplayId === switchDraw.gameplayId,
      ),
    ).toBe(true);
    expect(g.prompt("A").kind).toBe("choose_option");
    for (const observer of observers.slice(1))
      expect(readMatch(g.s, observer, g.scripts)).toMatchObject({ prompt: null });
    coldChoice(g, { kind: "choose_option", option });
    expect(g.s.players.A.deck.length).toBe(deck - 1 - (option ? 2 : 0));
    const usage = g.s.players.A.active!.id + "/" + mover.id;
    expect(g.s.players.A.entityAbilityUsed).toEqual(option ? [usage] : []);
    g.act({ kind: "retreat", bench: 0, discard: [] });
    expect(g.s.next.type).toBe("action");
    play(g, switchItem);
    target(g);
    if (!option) {
      expect(g.prompt("A").kind).toBe("choose_option");
      coldChoice(g, { kind: "choose_option", option: 1 });
      for (let i = 0; i < 2; i++) {
        play(g, switchItem);
        target(g);
      }
    }
    expect(g.s.players.A.entityAbilityUsed).toEqual([usage]);
    expect(g.s.players.A.deck.length).toBe(deck - 3);
    expect(g.s.next.type).toBe("action");
    expect(g.s.players.A.active!.layers.at(-1)!.card).toBeDefined();
    g.audit();
  },
);

test("retreat opens the reaction, but opposing-turn switch does not", () => {
  const gust = item("gust", [{ kind: "switch_active", side: "opponent", target: "bench" }]);
  const g = duel({
    A: [dummy, moving],
    B: [dummy, gust, gust],
    bench: { A: [1] },
    scripts: [mover],
  });
  g.act({ kind: "retreat", bench: 0, discard: [] });
  expect(g.prompt("A").kind).toBe("choose_option");
  coldChoice(g, { kind: "choose_option", option: 0 });
  g.act({ kind: "pass" });
  play(g, gust);
  target(g);
  expect(g.s.next.type).toBe("action");
  play(g, gust);
  target(g);
  expect(g.s.next.type).toBe("action");
  g.audit();
});

test("own-turn knockout promotion opens the reaction after the awarded prize", () => {
  const fragile = basic("fragile", { hp: 10 });
  const hurt = item("self knockout", [
    { kind: "select_target", side: "self", zone: "active" },
    { kind: "place_counter", count: 1 },
  ]);
  const g = duel({ A: [fragile, moving, hurt], B: [dummy], bench: { A: [1] }, scripts: [mover] });
  play(g, hurt);
  target(g);
  g.decide("B", { kind: "prize", slots: [0] });
  g.decide("A", { kind: "promote", bench: 0 });
  expect(g.prompt("A").kind).toBe("choose_option");
  coldChoice(g, { kind: "choose_option", option: 1 });
});

test("discard and transfer attachments do not dispatch opposing hand-attachment observers", () => {
  const watcher = basic("watcher", { abilities: [slot(monitor.id)] });
  const transfer: CardScript = {
    id: "test.transfer-attachment",
    effectExecute({ s, seat, ops, result }) {
      const a = s.players[seat].active!,
        b = s.players[seat].bench[0]!;
      const card = a.attachments[0]!.card;
      ops.flow.complete(
        result(Number(ops.board.transfer({ seat, id: a.id }, { seat, id: b.id }, card))),
      );
    },
  };
  const reattach: CardScript = {
    id: "test.reattach-discard",
    effectExecute({ s, seat, ops, result }) {
      const a = s.players[seat].active!,
        b = s.players[seat].bench[0]!;
      const card = b.attachments[0]!.card;
      ops.board.detach({ seat, id: b.id }, card);
      ops.flow.complete(result(ops.board.attach({ seat, id: a.id }, card, "discard")));
    },
  };
  const move = item("transfer", [{ kind: "behavior", id: transfer.id }]);
  const recover = item("reattach", [{ kind: "behavior", id: reattach.id }]);
  const g = duel({
    A: [dummy, dummy, energy, move, recover],
    B: [watcher],
    bench: { A: [1] },
    scripts: [monitor, transfer, reattach],
  });
  g.act({ kind: "attach", card: hand(g, energy), target: 0 });
  expect(g.s.players.A.active!.damageCounters).toBe(2);
  play(g, move);
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(1);
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(0);
  play(g, recover);
  expect(g.s.players.A.active!.attachments).toHaveLength(1);
  expect(g.s.players.A.active!.damageCounters).toBe(2);
  g.audit();
});

test("placing a condition-immunity Stadium cures the existing condition; replacement restores vulnerability", () => {
  const field: CardDefinition = {
    ...item("test field", [], "stadium"),
    staticModifiers: [
      {
        kind: "immune_conditions",
        scope: "both_boards",
        target: { kind: "hasEnergy", value: true },
        conditions: ["poison"],
        cureExisting: true,
      },
    ],
  };
  const replace = item("ordinary field", [], "stadium");
  const infect = item("infect", [poison]);
  const g = duel({ A: [dummy, field, energy, infect, infect], B: [dummy, replace] });
  g.act({ kind: "attach", card: hand(g, energy), target: 0 });
  play(g, infect);
  expect(g.s.players.A.active!.conditions.poison).not.toBeNull();
  g.act({ kind: "stadium", card: hand(g, field) });
  expect(g.s.players.A.active!.conditions.poison).toBeNull();
  g.act({ kind: "pass" });
  g.act({ kind: "stadium", card: hand(g, replace) });
  g.act({ kind: "pass" });
  play(g, infect);
  expect(g.s.players.A.active!.conditions.poison).not.toBeNull();
  g.audit();
});

test("fresh movement on opponent turn does not consume the reaction window", () => {
  const gust = item("fresh gust", [{ kind: "switch_active", side: "opponent", target: "bench" }]);
  const g = duel({ A: [dummy, moving], B: [dummy, gust], bench: { A: [1] }, scripts: [mover] });
  g.act({ kind: "pass" });
  play(g, gust);
  target(g);
  expect(g.s.players.A.active!.id).not.toBe(g.s.players.A.bench[0]!.id);
  expect(g.s.next.type).toBe("action");
  expect(g.s.players.A.entityAbilityUsed).toEqual([]);
  expect(g.s.events.some((e) => e.type === "moved_active")).toBe(false);
  g.audit();
});

test("promotion during checkup does not open or consume the movement reaction", () => {
  const fragile = basic("fragile", { hp: 10 });
  const infect = item("infect", [poison]);
  const g = duel({ A: [fragile, moving, infect], B: [dummy], bench: { A: [1] }, scripts: [mover] });
  play(g, infect);
  g.act({ kind: "pass" });
  g.decide("B", { kind: "prize", slots: [0] });
  g.decide("A", { kind: "promote", bench: 0 });
  expect(g.s.current).toBe("B");
  expect(g.s.next.type).toBe("action");
  expect(g.s.players.A.entityAbilityUsed).toEqual([]);
  expect(g.s.events.some((e) => e.type === "moved_active")).toBe(false);
  g.audit();
});

test("deferred observer effect uses the observing seat as controller, with private prompt and cold replay", () => {
  const observe: CardScript = {
    id: "test.observe-choice",
    didAttachFromHand({ seat, targetSeat }) {
      if (seat !== targetSeat)
        return {
          kind: "effects",
          nodes: [{ kind: "optional", nodes: [{ kind: "draw_cards", count: 1 }] }],
        };
    },
  };
  const watcher = basic("watching chooser", { abilities: [slot(observe.id)] });
  const g = duel({ A: [dummy, energy], B: [watcher], scripts: [observe] });
  const before = g.s.players.B.deck.length;
  g.act({ kind: "attach", card: hand(g, energy), target: 0 });
  expect(g.prompt("B").kind).toBe("choose_option");
  for (const observer of [observers[0], observers[2], observers[3]])
    expect(readMatch(g.s, observer, g.scripts)).toMatchObject({ prompt: null });
  coldChoice(g, { kind: "choose_option", option: 1 });
  expect(g.s.players.B.deck.length).toBe(before - 1);
  expect(g.s.current).toBe("A");
});
