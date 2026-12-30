import { expect, test } from "vitest";
import {
  advanceMatch,
  board,
  canonical,
  effectiveMaxHP,
  handRefs,
  other,
  readMatch,
  restoreMatch,
  type CardDefinition,
  type CardInstanceId,
  type CardScript,
  type RuleOps,
} from "@open-poke-dojo/engine";
import { basic, identity, observers, order } from "./duel.js";
import { attach, check, dummy, pass, play, source, special, testGame } from "./m71-fixture.js";
import { item } from "./m710-fixture.js";
import type { ScenarioGame } from "./table-scenarios.js";

const replacement: CardScript = {
  id: "test.detachment-replacement",
  wouldMoveZone: () => {
    throw Error("direct detachment invoked discard replacement");
  },
  didDetach: () => {
    throw Error("direct detachment invoked discard reaction");
  },
};
const bonus: CardDefinition = {
  ...special,
  ...identity("Bonus energy"),
  hpBonus: 30,
  script: replacement.id,
};
const boon = source("GC-001594");
const returning = (
  destination: NonNullable<Parameters<RuleOps["board"]["detach"]>[2]>,
  rival = false,
) => {
  const id = "test.direct-detachment";
  const script: CardScript = {
    id,
    canExecuteEffect: (s, seat) =>
      board(s.players[rival ? other(seat) : seat]).some((h) => h.attachments.length),
    effectPrompt({ seat, prompt }) {
      return prompt.selectAttachments({
        seat: rival ? other(seat) : seat,
        min: 1,
        max: 2,
        reason: "return_attachment",
      });
    },
    effectExecute({ s, seat, answer, ops, result }) {
      let n = 0;
      const owner = rival ? other(seat) : seat;
      if (answer?.kind === "attachments")
        for (const card of answer.cards) {
          const host = board(s.players[owner]).find((h) =>
            h.attachments.some((a) => a.card === card),
          )!;
          n += ops.board.detach({ seat: owner, id: host.id }, card, destination);
        }
      ops.flow.complete(result(n));
    },
  };
  return { script, trainer: item("Direct detachment", { kind: "behavior", id }) };
};

function select(g: ScenarioGame, count: number) {
  const prompt = g.prompt("A");
  const decision = {
    kind: "select_cards" as const,
    cards: prompt.options.slice(0, count).map(String),
  };
  const cold = restoreMatch(JSON.parse(JSON.stringify(g.s)), g.config, g.scripts);
  expect(cold.status).toBe("restored");
  if (cold.status !== "restored") throw Error("failed attachment waiting-point restore");
  const resumed = advanceMatch(
    cold.state,
    {
      actorSeat: "A",
      commandId: "d" + g.s.commitVersion,
      expectedPromptGeneration: prompt.generation,
      payload: { type: "decision", decision },
    },
    g.scripts,
  );
  g.decide("A", decision);
  expect(resumed.status).toBe("candidate");
  if (resumed.status !== "candidate") throw Error("failed attachment waiting-point continuation");
  expect(canonical(resumed.state)).toBe(canonical(g.s));
  for (const observer of observers)
    expect(readMatch(resumed.state, observer, g.scripts)).toEqual(
      readMatch(g.s, observer, g.scripts),
    );
}

test.each([
  ["hand", 1],
  ["hand", 2],
  ["deck_shuffle", 1],
  ["deck_shuffle", 2],
] as const)(
  "direct detachment to %s (%i cards) preserves identities and bypasses discard hooks",
  (destination, count) => {
    const { script, trainer } = returning(destination);
    let cards: CardInstanceId[] = [];
    let epochs = [0, 0];
    let refs: string[] = [];
    const g = testGame(
      [basic("Active"), dummy, boon, bonus, trainer],
      [
        attach(boon),
        pass,
        pass,
        attach(bonus, 1),
        play(trainer),
        check((s, game) => {
          const p = s.players.A;
          cards = board(p).flatMap((h) => h.attachments.map((a) => a.card));
          expect(cards).toHaveLength(2);
          expect(effectiveMaxHP(s, p.bench[0]!)).toBe(dummy.hp + 30);
          expect(game.prompt("A")).toMatchObject({ zone: "attachment", min: 1, max: 2 });
          epochs = [p.epoch, p.deckEpoch];
          refs = handRefs(s, "A");
          for (const o of observers.slice(1)) {
            expect(readMatch(s, o, game.scripts)).toMatchObject({
              prompt: null,
              players: { A: { hand: null } },
            });
          }
        }),
        check((_, game) => select(game, count)),
      ],
      {
        bench: { A: [1] },
        scripts: [script, replacement],
        granular: true,
        tape: destination === "deck_shuffle" ? [order(46), order(47)].slice(0, count) : [],
      },
    );
    const p = g.s.players.A;
    expect(board(p).flatMap((h) => h.attachments.map((a) => a.card))).toEqual(cards.slice(count));
    expect(effectiveMaxHP(g.s, p.bench[0]!)).toBe(dummy.hp + (count === 1 ? 30 : 0));
    expect(g.s.modifiers.some((m) => cards.slice(0, count).includes(m.sourceCardId))).toBe(false);
    expect(g.s.events.some((e) => e.type === "reattachmentScheduled")).toBe(false);
    expect(g.s.progress.delayed).toHaveLength(0);
    for (const card of cards.slice(0, count)) {
      expect([...p.discard, ...p.lostZone]).not.toContain(card);
      expect(destination === "hand" ? p.hand : p.deck).toContain(card);
    }
    if (destination === "deck_shuffle") {
      expect([p.epoch, p.deckEpoch]).toEqual(epochs.map((n) => n + count));
      expect(handRefs(g.s, "A").some((ref) => refs.includes(ref))).toBe(false);
    }
    for (const o of observers) {
      const view = readMatch(g.s, o, g.scripts);
      if (view.role === "verifier") throw Error("unexpected verifier");
      expect(view.prompt).toBeNull();
      if (o.role !== "player" || o.seat !== "A") expect(view.players.A.hand).toBeNull();
      for (const card of cards) expect(JSON.stringify(view)).not.toContain(card);
    }
  },
);

test("an opponent attachment returns only to its owner's hand", () => {
  const { script, trainer } = returning("hand", true);
  let selected: CardInstanceId | undefined;
  const g = testGame(
    [basic("Active"), trainer],
    [
      pass,
      attach(bonus),
      pass,
      play(trainer),
      check((s) => {
        selected = s.players.B.active!.attachments[0]!.card;
      }),
      check((_, game) => select(game, 1)),
    ],
    { B: [dummy, bonus], scripts: [script, replacement], granular: true },
  );
  expect(selected).toBeDefined();
  expect(g.s.players.A.hand).not.toContain(selected);
  expect(g.s.players.B.hand).toContain(selected);
  expect(g.s.players.B.active!.attachments).toHaveLength(0);
  expect(readMatch(g.s, observers[0], g.scripts)).toMatchObject({ players: { B: { hand: null } } });
});
