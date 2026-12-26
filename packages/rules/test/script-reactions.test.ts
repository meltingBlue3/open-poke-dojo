import { expect, it } from "vitest";
import { Energy, type CardScript, type CardDefinition } from "@open-poke-dojo/engine";
import { basic, duel, identity, order, slot } from "./duel.js";

const special = (script: string): CardDefinition => ({
  ...identity(script),
  category: "energy",
  basic: false,
  provides: [Energy.Psychic],
  script,
});
const host = basic("Host", { abilities: [slot("harmony")] });
const opponent = basic("Opponent");

it.each([false, true])(
  "resolves both hand attachment searches after binding the whole batch (granular %s)",
  (granular) => {
    const capture = special("energy.capture");
    const game = duel({
      A: [host, capture, capture],
      B: [opponent],
      granular,
      tape: [order(46), order(46)],
    });
    game.act({ kind: "attach_batch", cards: [game.hand(0), game.hand(1)], target: 0 });
    game.settle();
    expect(game.s.players.A.active!.attachments).toHaveLength(2);
    for (let i = 0; i < 2; i++) {
      expect(game.prompt("A").kind).toBe("select_cards");
      game.audit();
      game.decide("A", { kind: "select_cards", cards: [] });
      game.settle();
    }
    expect(game.s.next.type).toBe("action");
    expect(game.s.players.A.deckEpoch).toBe(3);
    game.audit();
  },
);

it("commits the full attachment cost once before searching and resuming", () => {
  const game = duel({
    A: [host, special("energy.aurora"), special("energy.capture")],
    B: [opponent],
    tape: [order(46)],
  });
  game.act({ kind: "attach_batch", cards: [game.hand(0), game.hand(1)], target: 0 });
  expect(game.s.players.A.active!.attachments).toHaveLength(0);
  const payment = game.prompt("A");
  expect(payment.kind).toBe("select_cards");
  game.audit();
  game.decide("A", { kind: "select_cards", cards: [String(payment.options[0])] });
  expect(game.s.players.A.active!.attachments).toHaveLength(2);
  expect(game.s.players.A.discard).toHaveLength(1);
  game.audit();
  game.decide("A", { kind: "select_cards", cards: [] });
  expect(game.s.next.type).toBe("action");
  expect(game.s.players.A.discard).toHaveLength(1);
  game.audit();
});

it("uses the A4 response source in A6 even if A5 removed it", () => {
  const response: CardScript = {
    id: "test.response",
    didTakeAttackDamage: ({ host, target, damage }) => host === target && damage > 0,
    effectExecute({ s, frame, ops, seat, result }) {
      expect(s.window).toBe("A6");
      expect(seat).toBe("B");
      expect(s.players.B.hand).toContain(frame.sourceCards[0]);
      ops.flow.complete(result(ops.zones.draw(seat, 1)));
    },
  };
  const sendBack: CardScript = {
    id: "test.return",
    effectExecute({ s, ops, result }) {
      const { blocked } = ops.board.leavePlay({ seat: "B", id: s.players.B.active!.id }, "hand");
      ops.flow.complete(result(blocked ? 0 : 1));
    },
  };
  const game = duel({
    A: [
      basic("Attacker", {
        attacks: [
          {
            id: "hit",
            name: "Hit",
            cost: [],
            damage: 10,
            a5Effect: [{ kind: "behavior", id: sendBack.id }],
          },
        ],
      }),
    ],
    B: [basic("Responder", { abilities: [slot(response.id)] }), opponent],
    bench: { B: [1] },
    scripts: [response, sendBack],
  });
  const deck = game.s.players.B.deck.length;
  game.act({ kind: "attack", attack: "hit" });
  expect(game.s.events.find((e) => e.type === "damage")?.responses).toMatchObject([
    { script: response.id },
  ]);
  expect(game.s.players.B.deck.length).toBeLessThan(deck);
  game.audit();
});

it("retains raw group flips while applying the ordered replacements to each result", () => {
  const first: CardScript = {
    id: "test.first",
    priority: -5,
    wouldFlipCoin: ({ value }) => !value,
  };
  const second: CardScript = { id: "test.second", wouldFlipCoin: ({ value }) => value };
  const game = duel({
    A: [
      basic("Active", { abilities: [slot(second.id), slot(first.id)] }),
      {
        ...identity("Coin"),
        category: "trainer",
        subtype: "item",
        requires: "none",
        effect: [{ kind: "coins", count: 2 }],
      },
    ],
    B: [opponent],
    scripts: [second, first],
    tape: [false, true],
  });
  game.act({ kind: "trainer", cards: [game.hand(0)] });
  expect(game.s.events.find((e) => e.type === "coinFlipped")).toMatchObject({
    flips: [true, false],
  });
  game.audit();
});
