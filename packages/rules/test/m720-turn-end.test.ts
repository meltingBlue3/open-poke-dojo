import {
  checkInvariants,
  other,
  readMatch,
  restoreMatch,
  type CardDefinition,
  type CardScript,
  type SeatId,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, observers, slot } from "./duel.js";

const pass = { kind: "pass" } as const;
const forced: CardScript = {
  id: "test.forced",
  onHostTurnEnd: ({ s, seat }) => s.current === seat,
  effectExecute({ s, seat, frame, ops, result }) {
    expect(s.window).toBe("Z");
    const active = frame.iterationTarget === s.players[seat].active!.id;
    ops.flow.complete(result(ops.zones.draw(seat, active ? 1 : 2)));
  },
};
const own: CardScript = {
  id: "test.own",
  onHostTurnEnd: ({ s, seat, host }) => s.current === seat && host === s.players[seat].active,
  effectPrompt: ({ prompt }) => prompt.choose({ values: [0, 1] }),
  effectExecute({ seat, ops, answer, result }) {
    const count = answer?.kind === "option" ? answer.option : 0;
    ops.flow.complete(result(ops.zones.draw(seat, count)));
  },
};
const rival: CardScript = {
  ...own,
  id: "test.rival",
  onHostTurnEnd: ({ s, seat }) => s.current !== seat,
};

function mon(name: string, ...scripts: CardScript[]) {
  return basic(name, { hp: 300, abilities: scripts.map((s) => slot(s.id)) });
}

test("mandatory native responses include both Active and Bench hosts", () => {
  const g = duel({
    A: [mon("front", forced), mon("back", forced)],
    B: [mon("b", forced)],
    bench: { A: [1] },
    scripts: [forced],
  });
  const before = g.s.players.A.deck.length;
  g.act(pass);
  expect(g.prompt("A")).toMatchObject({ kind: "choose_order", options: [0, 1], max: 2 });
  g.audit();
  g.decide("A", { kind: "choose_order", order: [1, 0] });
  expect(g.s.players.A.deck).toHaveLength(before - 3);
  expect(g.s.current).toBe("B");
  g.audit();
});

type Game = ReturnType<typeof duel>;
function waiting(g: Game, seat: SeatId, kind = "choose_option") {
  expect(g.s.window).toBe("Z");
  expect(g.s.checkpointOrigin).toBe("end_turn");
  expect(g.prompt(seat).kind).toBe(kind);
  expect(g.s.stack.every((f) => f.controller === seat)).toBe(true);
  for (const observer of observers) {
    const view = readMatch(g.s, observer, g.scripts);
    if (observer.role !== "player" || observer.seat !== seat)
      expect(view).toMatchObject({ prompt: null });
    expect(JSON.stringify(view)).not.toMatch(/stepState|test\.rival|root-|entity:[AB]:/);
  }
  g.audit();
}

test.each([0, 1])("the turn player answers first, then the other player (option %i)", (option) => {
  const g = duel({ A: [mon("a", own, rival)], B: [mon("b", own, rival)], scripts: [own, rival] });
  for (const turn of ["A", "B"] as const) {
    const after = other(turn),
      a = g.s.players[turn].deck.length,
      b = g.s.players[after].deck.length;
    const offset = g.s.events.length;
    g.act(pass);
    waiting(g, turn);
    g.decide(turn, { kind: "choose_option", option });
    waiting(g, after);
    expect(g.s.current).toBe(turn);
    expect(g.s.players[turn].deck).toHaveLength(a - option);
    expect(g.s.players[after].deck).toHaveLength(b);
    const windows = () =>
      g.s.events
        .slice(offset)
        .flatMap((e) =>
          e.type === "window" && (e.window === "Z" || e.window === "C") ? [e.window] : [],
        );
    expect(windows()).toEqual(["Z"]);
    g.decide(after, { kind: "choose_option", option: 1 });
    expect(g.s.current).toBe(after);
    expect(g.s.players[after].deck).toHaveLength(b - 2);
    expect(windows()).toEqual(["Z", "C"]);
    g.audit();
  }
});

test("the non-turn owner orders multiple responses after the first batch finishes", () => {
  const draw = { ...forced, id: "test.rival-forced", onHostTurnEnd: rival.onHostTurnEnd! };
  const g = duel({
    A: [mon("lead", own)],
    B: [mon("front", rival), mon("back", draw)],
    bench: { B: [1] },
    scripts: [own, rival, draw],
  });
  const before = g.s.players.B.deck.length;
  g.act(pass);
  waiting(g, "A");
  g.decide("A", { kind: "choose_option", option: 0 });
  waiting(g, "B", "choose_order");
  g.decide("B", { kind: "choose_order", order: [1, 0] });
  waiting(g, "B");
  expect(g.s.players.B.deck).toHaveLength(before - 2);
  g.decide("B", { kind: "choose_option", option: 1 });
  expect(g.s.players.B.deck).toHaveLength(before - 4);
  expect(g.s.current).toBe("B");
  g.audit();
});

const multi: CardScript = {
  id: "test.multistep",
  onHostTurnEnd: ({ s, seat }) => seat !== s.current && s.players[seat].hand.length === 6,
  effectPrompt({ frame, prompt, seat }) {
    return frame.stepState
      ? prompt.selectCards({ seat, zone: "hand", reason: "discard", min: 1, max: 1 })
      : prompt.choose({ values: [0, 1] });
  },
  effectValidateStepState(s, frame, data) {
    return (
      Object.keys(data).length === 1 &&
      data.drawn === s.players[frame.controller].hand.at(-1) &&
      data.drawn !== undefined
    );
  },
  effectExecute({ ops, seat, s, result, answer }) {
    if (answer?.kind === "option" && answer.option) {
      ops.zones.draw(seat, 1);
      return ops.flow.setStepState({ drawn: s.players[seat].hand.at(-1) });
    }
    const count =
      answer?.kind === "cards"
        ? ops.zones.move({ seat, from: "hand", to: "discard", cards: answer.cards })
        : 0;
    ops.flow.complete(result(count));
  },
};

test("a non-turn owner's in-progress response survives its own eligibility change", () => {
  const g = duel({ A: [mon("a")], B: [mon("b", multi)], scripts: [multi] });
  g.act(pass);
  waiting(g, "B");
  g.decide("B", { kind: "choose_option", option: 1 });
  waiting(g, "B", "select_cards");
  expect(g.prompt("B")).toMatchObject({ max: 1, min: 1 });
  const bad = structuredClone(g.s);
  const state = bad.stack.at(-1)!.stepState!;
  if (state.kind !== "behavior") throw Error("missing continuation");
  state.data.drawn = bad.players.A.hand[0];
  expect(checkInvariants(bad, g.scripts).some((x) => x.code === "I06")).toBe(true);
  expect(restoreMatch(bad, g.config, g.scripts).status).toBe("invalid");
  g.decide("B", { kind: "select_cards", cards: [String(g.prompt("B").options[0])] });
  expect(g.s.players.B.discard).toHaveLength(1);
  expect(g.s.players.B.hand).toHaveLength(7);
  g.audit();
});

function tool(script: string): CardDefinition {
  return {
    ...identity("tool-" + script),
    category: "trainer",
    subtype: "pokemon_tool",
    requires: "none",
    effect: [],
    script,
  };
}
test.each([true, false])(
  "the owner orders a native response and Leftovers before the other seat, tool first=%s",
  (toolFirst) => {
    const user = {
      ...mon("lead", own),
      attacks: [{ id: "hit", name: "Hit", damage: 0, cost: [], recoil: { user: 40 } }],
    };
    const g = duel({
      A: [user, tool("w4.leftovers")],
      B: [mon("rival", rival)],
      scripts: [own, rival],
    });
    g.act({ kind: "tool", card: g.hand(0), target: 0 });
    g.act({ kind: "attack", attack: "hit" });
    waiting(g, "A", "choose_order");
    g.decide("A", { kind: "choose_order", order: toolFirst ? [1, 0] : [0, 1] });
    waiting(g, "A");
    expect(g.s.players.A.active!.damageCounters).toBe(toolFirst ? 2 : 4);
    g.decide("A", { kind: "choose_option", option: 0 });
    waiting(g, "B");
    expect(g.s.players.A.active!.damageCounters).toBe(2);
    g.decide("B", { kind: "choose_option", option: 1 });
    expect(g.s.players.A.active!.damageCounters).toBe(2);
    expect(g.s.current).toBe("B");
    g.act(pass);
    expect(g.s.players.A.active!.damageCounters).toBe(2);
    g.audit();
  },
);

const zap: CardScript = {
  id: "test.end-counters",
  onHostTurnEnd: ({ s, seat }) => s.current === seat && s.turn === 3,
  effectExecute({ ops, result, seat, s }) {
    const victim = other(seat);
    const placed = ops.board.dealEffectCounters(
      { seat: victim, id: s.players[victim].active!.id },
      3,
    );
    ops.flow.complete(result(placed));
  },
};
test.each([true, false])(
  "Z respects ability protection and checks K only after both seats, protected=%s",
  (protect) => {
    const energy: CardDefinition = {
      ...identity("protection"),
      category: "energy",
      basic: false,
      energyProfile: { units: [[1]], protectAbilities: true },
    };
    const watch: CardScript = {
      ...rival,
      onHostTurnEnd: ({ s, seat }) => s.turn === 3 && s.current !== seat,
    };
    const g = duel({
      A: [mon("lead", zap)],
      B: [basic("fragile", { hp: 30 }), mon("back", watch), energy],
      bench: { B: [1] },
      scripts: [zap, watch],
    });
    g.act(pass);
    if (protect) g.act({ kind: "attach", card: g.hand(0), target: 0 });
    g.act(pass);
    g.act(pass);
    waiting(g, "B");
    expect(g.s.players.B.active!.damageCounters).toBe(protect ? 0 : 3);
    expect(g.s.pendingPrizes).toEqual([]);
    g.decide("B", { kind: "choose_option", option: 0 });
    if (!protect) {
      expect(g.s.checkpointOrigin).toBe("end_turn");
      expect(g.prompt("A").kind).toBe("prize");
      g.audit();
      g.decide("A", { kind: "prize", slots: [0] });
      g.decide("B", { kind: "promote", bench: 0 });
    }
    expect(g.s.previousTurn?.knockouts).toHaveLength(protect ? 0 : 1);
    g.audit();
  },
);

test("the mixed Z order preserves the active response's source print and private choices", () => {
  const g = duel({
    A: [
      mon("host", own),
      tool("w4.powerglass"),
      {
        ...identity("discard-one"),
        category: "trainer",
        subtype: "item",
        requires: "none",
        effect: [{ kind: "pay_discard_cost", count: 1, filter: "energy" }],
      },
    ],
    B: [mon("rival", rival)],
    scripts: [own, rival],
  });
  g.act({ kind: "tool", card: g.hand(0), target: 0 });
  g.act({ kind: "trainer", cards: [g.hand(0)] });
  g.decide("A", { kind: "select_cards", cards: [String(g.prompt("A").options[0])] });
  const host = g.s.players.A.active!,
    card = host.attachments[0]!.card;
  g.act(pass);
  waiting(g, "A", "choose_order");
  g.decide("A", { kind: "choose_order", order: [1, 0] });
  waiting(g, "A", "select_cards");
  const view = readMatch(g.s, observers[0], g.scripts);
  expect(view).toMatchObject({ promptMeta: { sourcePrint: g.s.instances[card]!.printId } });
  expect(g.prompt("A")).toMatchObject({ min: 0, max: 1 });
  g.decide("A", { kind: "select_cards", cards: [String(g.prompt("A").options[0])] });
  waiting(g, "A");
  expect(g.s.players.A.active!.attachments).toHaveLength(2);
  g.decide("A", { kind: "choose_option", option: 1 });
  waiting(g, "B");
  g.decide("B", { kind: "choose_option", option: 1 });
  g.audit();
});

test("only active native slots count, excluding suppressed, departed, expired and bare card bindings", () => {
  const silence: CardScript = {
    id: "test.silence",
    onQuerySuppression: ({ slot }) => slot.id === own.id,
  };
  const leave: CardScript = {
    id: "test.depart",
    effectExecute({ ops, s, seat, result }) {
      const target = { seat, id: s.players[seat].bench[0]!.id };
      ops.flow.complete(result(Number(!ops.board.leavePlay(target, "hand", true).blocked)));
    },
  };
  const expire: CardScript = { ...own, id: "test.expire", onTurnEnd: () => "discard" };
  const attack = {
    id: "hit",
    name: "Hit",
    damage: 0,
    cost: [],
    a5Effect: [{ kind: "behavior" as const, id: leave.id }],
  };
  const g = duel({
    A: [
      { ...mon("suppressed", own), script: forced.id, attacks: [attack] },
      mon("depart", forced),
      tool(expire.id),
    ],
    B: [mon("silencer", silence)],
    bench: { A: [1] },
    scripts: [own, forced, leave, silence, expire],
  });
  g.act({ kind: "tool", card: g.hand(0), target: 0 });
  const before = g.s.players.A.deck.length;
  g.act({ kind: "attack", attack: "hit" });
  expect(g.s.next.type).toBe("action");
  expect(g.s.current).toBe("B");
  expect(g.s.players.A.bench).toEqual([]);
  expect(g.s.players.A.active!.attachments).toEqual([]);
  expect(g.s.players.A.discard).toHaveLength(1);
  expect(g.s.players.A.deck).toHaveLength(before);
  g.audit();
});

test.each([true, false])(
  "a non-turn bench ability can condition an optional on a coin (%s)",
  (heads) => {
    const coin: CardScript = {
      ...rival,
      effectExecute({ seat, ops, answer, result }) {
        const gain = answer?.kind === "option" && answer.option && ops.flow.flipCoin("end-trigger");
        ops.flow.complete(result(gain ? ops.zones.draw(seat, 1) : 0));
      },
    };
    const g = duel({
      A: [mon("a", forced)],
      B: [mon("b"), mon("reserve", coin)],
      bench: { B: [1] },
      scripts: [forced, coin],
      tape: [heads],
    });
    g.act(pass);
    waiting(g, "B");
    expect(g.s.players.A.hand).toHaveLength(8);
    g.decide("B", { kind: "choose_option", option: 1 });
    expect(g.s.players.B.hand).toHaveLength(heads ? 7 : 6);
    expect(g.s.random.records.at(-1)).toMatchObject({ purpose: "end-trigger", result: heads });
    g.audit();
  },
);

test("a completed Z source may leave play before the next ordered prompt is restored", () => {
  const depart: CardScript = {
    id: "test.depart",
    priority: -1,
    onHostTurnEnd: ({ s, seat }) => s.current === seat,
    effectExecute({ frame, ops, seat, result }) {
      const { blocked } = ops.board.leavePlay({ seat, id: frame.iterationTarget! }, "hand");
      ops.flow.complete(result(Number(!blocked)));
    },
  };
  const g = duel({
    A: [mon("lead", own), mon("returning", depart)],
    B: [mon("other", rival)],
    bench: { A: [1] },
    scripts: [own, depart, rival],
  });
  g.act(pass);
  waiting(g, "A", "choose_order");
  const card = g.s.players.A.bench[0]!.layers[0]!.card;
  g.decide("A", { kind: "choose_order", order: [0, 1] });
  expect(g.s.players.A.hand).toContain(card);
  expect(g.s.players.A.bench).toEqual([]);
  waiting(g, "A");
  g.decide("A", { kind: "choose_option", option: 0 });
  waiting(g, "B");
  g.decide("B", { kind: "choose_option", option: 1 });
  expect(g.s.current).toBe("B");
  g.audit();
});
