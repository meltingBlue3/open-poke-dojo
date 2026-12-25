import { expect, it } from "vitest";
import {
  advanceMatch,
  createBehaviorSet,
  createMatch,
  handRefs,
  legalActions,
  withBehaviorSet,
  type CardBehaviorSet,
  type CardDefinition,
  type CardDefinitionId,
  type Decision,
  type GameplayCardId,
  type MatchConfig,
  type MatchState,
  type SeatId,
} from "../src/index.js";

const identity = (name: string) => ({
  name,
  gameplayId: name as GameplayCardId,
  definitionId: name as CardDefinitionId,
});
const behaviorId = "test-trainer-preflight";
function config(): MatchConfig {
  const defs: CardDefinition[] = [
    {
      ...identity("Host"),
      category: "pokemon",
      basic: true,
      hp: 100,
      retreat: 1,
      attribute: 5,
      weakness: null,
      resistance: null,
      abilities: [],
      attacks: [{ id: "test-hit", name: "Hit", damage: 10, cost: [] }],
    },
    {
      ...identity("Item"),
      category: "trainer",
      subtype: "item",
      requires: "none",
      effect: [
        { kind: "pay_discard_cost", count: 1 },
        { kind: "behavior", id: behaviorId, params: { points: 2 } },
      ],
    },
    { ...identity("Energy"), category: "energy", basic: true, provides: [5] },
  ];
  const deck = (head: number[]) => [...head, ...Array<number>(60 - head.length).fill(3)];
  const order = Array.from({ length: 60 }, (_, i) => i);
  return {
    matchId: "l5-preflight",
    rules: {
      version: "l5",
      deckSize: 60,
      benchSize: 5,
      prizeCount: 6,
      copyLimit: 4,
      firstTurn: { attack: true, supporter: false },
    },
    content: {
      version: "l5",
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
      prints: Object.fromEntries(
        defs.map((d, i) => [i + 1, { printId: i + 1, gameplayId: d.gameplayId }]),
      ),
    },
    decks: { A: deck([1, 2]), B: deck([1]) },
    random: { version: "scripted-tape-v1", tape: [true, order, order] },
  };
}
function answer(s: MatchState, seat: SeatId, decision: Decision, set: CardBehaviorSet) {
  const r = advanceMatch(
    s,
    {
      commandId: "decision-" + s.commitVersion,
      actorSeat: seat,
      expectedPromptGeneration: s.observerPromptSeq[seat],
      payload: { type: "decision", decision },
    },
    set,
  );
  expect(r.status).toBe("candidate");
  return r.state;
}
function opening(set: CardBehaviorSet) {
  let s = createMatch(config(), set).state;
  s = answer(s, "A", { kind: "order", choice: "first" }, set);
  for (const seat of ["A", "B"] as const) {
    s = answer(s, seat, { kind: "placement", active: handRefs(s, seat)[0]!, bench: [] }, set);
  }
  return s;
}
function behaviors(allowed: boolean) {
  return createBehaviorSet([
    {
      id: behaviorId,
      canExecuteEffect(s, seat, source, params) {
        expect(seat).toBe("A");
        expect(source).toBeTruthy();
        expect(s.instances[source!]?.printId).toBe(2);
        expect(s.players.A.hand).toContain(source);
        expect(() => s.players.A.hand.splice(0, 1)).toThrow(/read-only/);
        expect(() => {
          params!.points = 9;
        }).toThrow(/read-only/);
        return allowed;
      },
      effectExecute({ m, result }) {
        m.complete(result(1));
      },
    },
  ]);
}
it("checks read-only plugin eligibility after Trainer cost before declaring its actual source", () => {
  const disabled = behaviors(false),
    enabled = behaviors(true);
  const s = opening(disabled);
  const action = withBehaviorSet(enabled, () => legalActions(s, "A")).find(
    (a) => a.kind === "trainer",
  );
  expect(action).toBeDefined();
  expect(
    withBehaviorSet(disabled, () => legalActions(s, "A")).some((a) => a.kind === "trainer"),
  ).toBe(false);
  const input = {
    commandId: "trainer-preflight",
    actorSeat: "A" as const,
    expectedCommitVersion: s.commitVersion,
    payload: { type: "action" as const, action: action! },
  };
  expect(advanceMatch(s, input, disabled).status).toBe("rejected");
  expect(advanceMatch(s, input, enabled).status).toBe("candidate");
});
