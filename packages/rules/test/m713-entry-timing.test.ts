import {
  advanceMatch,
  canonical,
  readMatch,
  restoreMatch,
  type CardDefinition,
  type CardScript,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, observers, slot } from "./duel.js";

test("an entry fact survives a second switch in one action when the same form is still on the Bench", () => {
  const movement: CardScript = {
    id: "test.returned-to-bench-after-entry",
    didMoveToActive: () => ({
      kind: "effects",
      nodes: [{ kind: "optional", nodes: [{ kind: "draw_cards", count: 1 }] }],
    }),
  };
  const entrant = basic("entrant", { abilities: [slot(movement.id, "entity")] });
  const active = basic("original active");
  const supporter: CardDefinition = {
    ...identity("double switch"),
    category: "trainer",
    subtype: "supporter",
    requires: "none",
    effect: [
      { kind: "switch_active", side: "self", target: "active" },
      { kind: "switch_active", side: "self", target: "active" },
      { kind: "draw_cards", count: 1 },
    ],
  };
  const g = duel({
    A: [active, entrant, supporter],
    B: [active],
    bench: { A: [1] },
    scripts: [movement],
  });
  g.act({ kind: "pass" });
  g.act({ kind: "pass" });
  const hand = g.s.players.A.hand.findIndex(
    (card) =>
      g.config.content.prints[g.s.instances[card]!.printId]!.gameplayId === supporter.gameplayId,
  );
  const original = g.s.players.A.active!.id;
  const moved = g.s.players.A.bench[0]!.id;
  const deck = g.s.players.A.deck.length;
  g.act({ kind: "trainer", cards: [g.hand(hand)] });
  const swap = () =>
    g.decide("A", { kind: "select_target", target: String(g.prompt("A").options[0]) });
  swap();
  expect(g.s.players.A.active!.id).toBe(moved);
  expect(g.prompt("A").kind).toBe("select_target");
  g.audit();
  swap();
  expect(g.s.players.A.active!.id).toBe(original);
  expect(g.s.players.A.bench[0]!.id).toBe(moved);
  expect(g.s.players.A.deck.length).toBe(deck - 1);
  expect(g.prompt("A").kind).toBe("choose_option");
  expect(g.s.stack[0]!.iterationTarget).toBe(moved);
  expect(g.s.players.A.entityAbilityUsed).toEqual([]);
  g.audit();
  const pending = g.s;
  const restored = restoreMatch(JSON.parse(JSON.stringify(pending)), g.config, g.scripts);
  expect(restored.status).toBe("restored");
  if (restored.status !== "restored") throw Error("restore failed");
  const decision = { kind: "choose_option", option: 1 } as const;
  const cold = advanceMatch(
    restored.state,
    {
      actorSeat: "A",
      commandId: "d" + pending.commitVersion,
      expectedPromptGeneration: pending.observerPromptSeq.A,
      payload: { type: "decision", decision },
    },
    g.scripts,
  );
  expect(cold.status).toBe("candidate");
  if (cold.status !== "candidate") throw Error("cold resolution failed");
  g.decide("A", decision);
  expect(g.s.players.A.entityAbilityUsed).toEqual([moved + "/" + movement.id]);
  expect(g.s.players.A.deck.length).toBe(deck - 2);
  expect(g.s.next.type).toBe("action");
  expect(canonical(cold.state)).toBe(canonical(g.s));
  for (const observer of observers)
    expect(readMatch(cold.state, observer, g.scripts)).toEqual(readMatch(g.s, observer, g.scripts));
  g.audit();
});
