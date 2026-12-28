import { Energy, type CardDefinition, type CardScript } from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, order } from "./duel.js";

const energy: CardDefinition = {
  ...identity("energy"),
  category: "energy",
  basic: true,
  provides: [Energy.Water],
};
const tool: CardDefinition = {
  ...identity("tool"),
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  effect: [],
};
const mode = ["hand", "deck", "energy", "two groups"] as const;
test.each(mode)("audit of existing board operations: %s", (destination) => {
  const move: CardScript = {
    id: "test.group",
    effectExecute({ s, seat, ops, result }) {
      const [host, second] = s.players[seat].bench;
      const target = { seat, id: host!.id };
      if (destination === "energy") {
        const attached = host!.attachments.find((a) => a.role === "basic_energy")!;
        return ops.flow.complete(result(ops.board.detach(target, attached.card, "hand")));
      }
      const moved = ops.board.leavePlay(target, destination === "hand" ? "hand" : "deck", true);
      if (destination === "two groups") ops.board.leavePlay({ seat, id: second!.id }, "deck");
      ops.flow.complete(result(Number(!moved.blocked)));
    },
  };
  const attacker = basic("user", {
    attacks: [
      {
        id: "test",
        name: "Test",
        damage: 0,
        cost: [],
        a5Effect: [{ kind: "behavior", id: move.id }],
      },
    ],
  });
  const g = duel({
    A: [attacker, basic("first"), basic("second"), tool, energy],
    B: [basic("rival")],
    bench: { A: [1, 2] },
    scripts: [move],
    tape: [order(49), order(50)],
  });
  g.act({ kind: "tool", card: g.hand(0), target: 1 });
  g.act({ kind: "attach", card: g.hand(0), target: 1 });
  const [first, second] = g.s.players.A.bench;
  const energyId = first!.attachments[1]!.card;
  const group = [first!.layers[0]!.card, first!.attachments[0]!.card, energyId];
  const start = g.s.events.length;
  g.act({ kind: "attack", attack: "test" });
  const after = g.s.players.A;
  const events = g.s.events.slice(start);
  expect(after.discard).toEqual([]);
  expect(events.some((e) => e.type === "cardsDiscarded" || e.type === "knockout")).toBe(false);
  const shuffled = events.filter((e) => e.type === "deckShuffled");
  if (destination === "energy") {
    expect(after.hand).toContain(energyId);
    expect(after.bench[0]!.attachments.map((a) => a.card)).toEqual([group[1]]);
    expect(shuffled).toHaveLength(0);
  } else if (destination === "hand") {
    expect(after.hand).toEqual(expect.arrayContaining(group));
    expect(after.bench).toHaveLength(1);
    expect(shuffled).toHaveLength(0);
  } else {
    expect(after.deck).toEqual(expect.arrayContaining(group));
    if (destination === "two groups") {
      expect(after.deck).toContain(second!.layers[0]!.card);
      // Two single removals cannot witness one batch shuffle.
      expect(shuffled).toHaveLength(2);
    } else expect(shuffled).toHaveLength(1);
  }
  g.audit();
});
