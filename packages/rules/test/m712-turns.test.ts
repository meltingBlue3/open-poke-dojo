import { expect, test } from "vitest";
import {
  readMatch,
  createMatch,
  advanceMatch,
  handRefs,
  legalActions,
  type EffectNode,
  type AttackSlotDefinition,
  type SeatId,
  type AdvanceInput,
} from "@open-poke-dojo/engine";
import { basic, observers, order, scenario } from "./duel.js";
import { check, dummy, hit, host, pass, play, prompt, testGame, G, L } from "./m71-fixture.js";
import { draw, pad, paired, secret } from "./m710-fixture.js";
import { createRulesScriptSet } from "../src/index.js";

const move = (name: string, nodes: EffectNode[], fields: Partial<AttackSlotDefinition> = {}) =>
  basic(name, {
    hp: 600,
    attacks: [{ id: "hit", name: "hit", cost: [], damage: 0, a5Effect: nodes, ...fields }],
  });
const mill = (side: "self" | "opponent", count: number): EffectNode => ({
  kind: "behavior",
  id: side === "self" ? "resource.discard_top" : "rules.discard-opponent-top",
  params: { count },
});
const reorder = (side: "self" | "opponent", count = 3): EffectNode => ({
  kind: "look_top",
  side,
  count,
  reorder: true,
});
test.each(["self", "opponent"] as const)(
  "mill variant discards only available cards from %s deck",
  (side) => {
    const a = move("mill", [mill(side, 2)]);
    const g = testGame([a], [hit("hit")]);
    expect(g.s.players[side === "self" ? "A" : "B"].discard).toHaveLength(2);
    expect(g.s.players[side === "self" ? "B" : "A"].discard).toHaveLength(0);
  },
);
test("both draw counts separately and includes the normal next-turn draw", () => {
  const a = move("both draw", [{ kind: "draw_cards", side: "both", count: 2 }]);
  const g = testGame([a], [hit("hit")]);
  expect(g.s.players.A.deck).toHaveLength(44);
  expect(g.s.players.B.deck).toHaveLength(44);
  expect(g.s.players.A.hand).toHaveLength(9);
  expect(g.s.players.B.hand).toHaveLength(9);
});
const orderTop = (seat: SeatId, n: number) =>
  prompt((p, g) => {
    expect(p).toMatchObject({
      kind: "choose_order",
      reason: "reorder_top",
      targetSeat: seat,
      max: n,
    });
    expect(p.candidates?.map((c) => c.print)).toEqual(
      g.s.players[seat].deck.slice(0, n).map((id) => g.s.instances[id]!.printId),
    );
    for (const observer of observers.slice(1)) {
      const view = readMatch(g.s, observer, g.scripts);
      expect(view).toMatchObject({ prompt: null, viewing: null });
    }
    return { kind: "choose_order", order: order(n).reverse() };
  });
test("own reorder is private and changes only the seen packet", () => {
  const a = move("own reorder", [reorder("self")]);
  const g = paired((swap) => ({
    A: [...pad([a], 14), ...secret(swap), G, L],
    steps: [hit("hit"), orderTop("A", 3)],
  }));
  expect(g.s.players.A.deck.slice(0, 4)).toEqual(["A:16", "A:15", "A:14", "A:17"]);
});
test("opponent reorder reveals only to actor until rival draws reordered top", () => {
  const a = move("opponent reorder", [reorder("opponent")]);
  const g = testGame([a], [hit("hit"), orderTop("B", 3)], { B: [...pad([dummy], 13), G, L, G, L] });
  expect(g.s.players.B.hand.at(-1)).toBe("B:15");
  expect(g.s.players.B.deck.slice(0, 3)).toEqual(["B:14", "B:13", "B:16"]);
});
test.each([0, 1])("own reorder settles with %i cards left", (n) => {
  const thin = draw(46 - n);
  const a = move("thin reorder", [reorder("self")]);
  const g = testGame([a, thin], [play(thin), hit("hit"), ...(n ? [orderTop("A", n)] : [])]);
  expect(g.s.players.A.deck).toHaveLength(n);
  expect(g.s.current).toBe("B");
});
test.each([0, 1])("peek and take or discard/redraw chooses branch %i", (n) => {
  const a = move("take or redraw", [{ kind: "look_top", count: 1, discardAndDraw: true }]);
  const spec = (swap: boolean) => ({
    A: [...pad([a], 14), ...secret(swap)],
    steps: [
      hit("hit"),
      prompt((p, g) => {
        expect(p).toMatchObject({ filterDesc: "look_choose_discard_draw", min: 0, max: 1 });
        for (const o of observers.slice(1))
          expect(readMatch(g.s, o, g.scripts)).toMatchObject({ prompt: null, viewing: null });
        return { kind: "select_cards", cards: p.options.slice(0, n).map(String) };
      }),
    ],
  });
  const own = spec(false);
  const g = n ? paired(spec) : testGame(own.A, own.steps);
  expect(g.s.players.A.hand.at(-1)).toBe(n ? "A:14" : "A:15");
  expect(g.s.players.A.discard).toEqual(n ? [] : ["A:14"]);
});
test.each([true, false])("coin gust only switches after heads=%s", (heads) => {
  const a = move("coin gust", [
    {
      kind: "random_branch",
      heads: [{ kind: "switch_active", side: "opponent", target: "bench" }],
      tails: [],
    },
  ]);
  const rival = basic("pivot", { hp: 600 });
  const g = testGame([a], [hit("hit"), ...(heads ? [host(0)] : [])], {
    B: [dummy, rival],
    bench: { B: [1] },
    tape: [heads],
  });
  expect(g.s.players.B.active!.layers.at(-1)!.card).toBe(heads ? "B:1" : "B:0");
  const empty = testGame([a], [hit("hit")], { tape: [heads] });
  expect(empty.s.players.B.active!.layers.at(-1)!.card).toBe("B:0");
});
test.each([true, false])("coin heal only heals existing counters after heads=%s", (heads) => {
  const a = move("coin heal", [
    { kind: "random_branch", heads: [{ kind: "heal", target: "source", amount: 30 }], tails: [] },
  ]);
  const g = testGame([a], [pass, hit("hit"), hit("hit")], { tape: [heads] });
  expect(g.s.players.A.active!.damageCounters).toBe(heads ? 0 : 1);
  expect(testGame([a], [hit("hit")], { tape: [heads] }).s.players.A.active!.damageCounters).toBe(0);
});
test("next turn attack lock rejects the same entity and expires", () => {
  const a = move("lock", [
    {
      kind: "modifier",
      side: "opponent",
      modifier: {
        kind: "cannot_attack",
        scope: "entity",
        duration: "until_end_of_opponent_next_turn",
        value: 1,
      },
    },
  ]);
  const permitted = (yes: boolean) =>
    check((_, g) => expect(g.actions().some((x) => x.kind === "attack")).toBe(yes));
  testGame([a], [hit("hit"), permitted(false), pass, pass, permitted(true)]);
});
const evolutionNodes: EffectNode[] = [
  { kind: "evolve_from_deck", target: "source", ignoreTiming: true },
  { kind: "shuffle_deck" },
];
const small = move("predecessor", evolutionNodes);
const stage = basic("evolution", {
  basic: false,
  stage: "stage1",
  evolvesFrom: small.name,
  hp: 600,
});
test("source evolution picks eligible card in deck and preserves same-name bench source", () => {
  const g = testGame(
    [...pad([small, small], 14), stage],
    [
      hit("hit"),
      prompt((p) => {
        expect(p).toMatchObject({ filterDesc: "evolve_from_deck", zone: "deck", max: 1 });
        expect(p.options).toHaveLength(1);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
    { bench: { A: [1] }, tape: [order(45)] },
  );
  expect(g.s.players.A.active!.layers.map((l) => l.card)).toEqual(["A:0", "A:14"]);
  expect(g.s.players.A.bench[0]!.layers.map((l) => l.card)).toEqual(["A:1"]);
});
test("source evolution still shuffles after no choice; empty deck settles naturally", () => {
  const g = testGame([small], [hit("hit")], { tape: [order(46)] });
  expect(g.s.players.A.active!.layers.map((l) => l.card)).toEqual(["A:0"]);
  expect(g.s.random.requests).toBe(4);
  const thin = draw(46);
  const empty = testGame([small, thin], [play(thin), hit("hit")], { tape: [[]] });
  expect(empty.s.players.A.deck).toHaveLength(0);
  expect(empty.s.current).toBe("B");
});
test.each([false, true])(
  "opening evolution exception obeys real no-first-turn-attack rules (%s)",
  (allowed) => {
    const user = move(
      "opening",
      evolutionNodes,
      allowed ? { requirements: { firstTurn: true } } : {},
    );
    const config = scenario({ A: [user], B: [dummy] });
    config.rules.firstTurn = { attack: false, supporter: false };
    const scripts = createRulesScriptSet();
    let s = createMatch(config, scripts).state;
    const apply = (input: AdvanceInput) => {
      const result = advanceMatch(s, input, scripts);
      if (result.status !== "candidate") throw Error("rejected setup step");
      s = result.state;
    };
    const decide = (
      seat: SeatId,
      decision: Extract<AdvanceInput["payload"], { type: "decision" }>["decision"],
    ) =>
      apply({
        actorSeat: seat,
        commandId: "d" + s.commitVersion,
        expectedPromptGeneration: s.observerPromptSeq[seat],
        payload: { type: "decision", decision },
      });
    decide("A", { kind: "order", choice: "first" });
    for (const seat of ["A", "B"] as const)
      decide(seat, { kind: "placement", active: handRefs(s, seat)[0]!, bench: [] });
    while (s.next.type === "auto_continue")
      apply({
        actorSeat: "system",
        commandId: "c" + s.commitVersion,
        expectedCommitVersion: s.commitVersion,
        payload: { type: "auto_continue" },
      });
    expect(legalActions(s, "A", scripts).some((a) => a.kind === "attack")).toBe(allowed);
  },
);
test.each([0, 1])("peek then optionally discard top %i through separate private decisions", (n) => {
  const a = move("peek then discard", [{ kind: "behavior", id: "std.choose-discard-top" }]);
  const g = testGame(
    [...pad([a], 14), G, L],
    [
      hit("hit"),
      prompt((p, g) => {
        expect(p).toMatchObject({ reason: "inspect_top", zone: "deck", min: 0, max: 0 });
        expect(p.candidates?.map((c) => c.print)).toEqual([
          g.s.instances[g.s.players.A.deck[0]!]!.printId,
        ]);
        for (const o of observers.slice(1))
          expect(readMatch(g.s, o, g.scripts)).toMatchObject({ prompt: null, viewing: null });
        return { kind: "select_cards", cards: [] };
      }),
      prompt((p) => {
        expect(p).toMatchObject({
          kind: "choose_option",
          reason: "discard_top_count",
          options: [0, 1],
        });
        return { kind: "choose_option", option: n };
      }),
    ],
  );
  expect(g.s.players.A.discard).toEqual(n ? ["A:14"] : []);
  expect(g.s.players.A.deck[0]).toBe(n ? "A:15" : "A:14");
});
test("empty peek deck never creates an empty inspect or optional prompt", () => {
  const a = move("empty peek then discard", [{ kind: "behavior", id: "std.choose-discard-top" }]);
  const thin = draw(46);
  const g = testGame([a, thin], [play(thin), hit("hit")]);
  expect(g.s.players.A.deck).toHaveLength(0);
  expect(g.s.current).toBe("B");
});

test.each([0, 1])("top mill or take/redraw on a deck with only %i card(s)", (n) => {
  const thin = draw(46 - n);
  const miller = move("thin mill", [mill("self", 3)]);
  const g = testGame([miller, thin], [play(thin), hit("hit")]);
  expect(g.s.players.A.deck).toHaveLength(0);
  expect(g.s.players.A.discard).toHaveLength(n + 1);
  const picker = move("thin picker", [{ kind: "look_top", count: 1, discardAndDraw: true }]);
  const take = testGame(
    [picker, thin],
    [play(thin), hit("hit"), ...(n ? [prompt(() => ({ kind: "select_cards", cards: [] }))] : [])],
  );
  expect(take.s.players.A.deck).toHaveLength(0);
  expect(take.s.players.A.discard).toHaveLength(n + 1);
  expect(take.s.current).toBe("B");
});
