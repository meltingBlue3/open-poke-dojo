import {
  handRefs,
  other,
  readMatch,
  type CardDefinition,
  type CardScript,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, observers, order } from "./duel.js";

const batch: CardScript = {
  id: "test.deck-return",
  effectExecute({ s, seat, ops, result }) {
    const owner = other(seat);
    const targets = s.players[owner].bench.map((h) => ({ seat: owner, id: h.id }));
    let count = 0;
    for (const target of targets) if (!ops.board.leavePlay(target, "deck_bottom").blocked) count++;
    if (count) ops.flow.shuffle(owner);
    ops.flow.complete(result(count));
  },
};
function attacker(script: CardScript) {
  return basic("user", {
    attacks: [
      {
        id: "hit",
        name: "Hit",
        damage: 0,
        cost: [],
        a5Effect: [{ kind: "behavior", id: script.id }],
      },
    ],
  });
}
const hit = { kind: "attack", attack: "hit" } as const;
const tool: CardDefinition = {
  ...identity("tool"),
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  effect: [],
};
const energy: CardDefinition = {
  ...identity("energy"),
  category: "energy",
  basic: true,
  provides: [1],
};

test("two complete groups return to one deck with one shuffle and reference rotation", () => {
  const base = basic("base");
  const next = basic("evolved", { basic: false, stage: "stage1", evolvesFrom: base.name });
  const g = duel({
    A: [attacker(batch)],
    B: [basic("rival"), base, basic("reserve"), tool, energy, next],
    bench: { B: [1, 2] },
    scripts: [batch],
    tape: [order(50).reverse()],
  });
  g.act({ kind: "pass" });
  g.act({ kind: "tool", card: g.hand(0), target: 1 });
  g.act({ kind: "attach", card: g.hand(0), target: 2 });
  g.act({ kind: "pass" });
  g.act({ kind: "pass" });
  g.act({ kind: "evolve", card: g.hand(0), target: 1 });
  g.act({ kind: "pass" });
  const before = g.s.players.B;
  const refs = handRefs(g.s, "B");
  const members = before.bench.flatMap((h) => [
    ...h.layers.map((l) => l.card),
    ...h.attachments.map((a) => a.card),
  ]);
  expect(members).toHaveLength(5);
  const offset = g.s.events.length;
  g.act(hit);
  const after = g.s.players.B;
  const events = g.s.events.slice(offset);
  expect(after.bench).toEqual([]);
  expect(after.discard).toEqual([]);
  expect(events.filter((e) => e.type === "cardsDiscarded" || e.type === "knockout")).toHaveLength(
    0,
  );
  expect(events.filter((e) => e.type === "deckShuffled")).toEqual([
    { type: "deckShuffled", seat: "B" },
  ]);
  expect(after.deckEpoch).toBe(before.deckEpoch + 1);
  expect(after.epoch).toBe(before.epoch + 1);
  expect(handRefs(g.s, "B").some((r) => refs.includes(r))).toBe(false);
  expect(after.hand.at(-1)).toBe(members.at(-1));
  expect(after.deck).toEqual([...before.deck, ...members].reverse().slice(1));
  g.audit();
});

const guarded = basic("protected", { protections: { preventAttackEffects: true } });
test.each([
  ["empty", [], 0],
  ["protected", [guarded], 0],
  ["single", [basic("one")], 1],
  ["partial", [guarded, basic("one")], 1],
] as const)("same-deck return checks each group before moving it (%s)", (_, bench, count) => {
  const g = duel({
    A: [attacker(batch)],
    B: [basic("lead"), ...bench],
    bench: { B: bench.map((_, i) => i + 1) },
    scripts: [batch],
    tape: count ? [order(48)] : [],
  });
  const before = g.s.players.B;
  g.act(hit);
  const after = g.s.players.B;
  expect(after.bench).toEqual(before.bench.slice(0, bench.length - count));
  expect(after.discard).toEqual([]);
  expect(after.deckEpoch).toBe(before.deckEpoch + count);
  expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(count);
  expect(g.s.events.filter((e) => e.type === "effectBlocked")).toHaveLength(bench.length - count);
  g.audit();
});

const search: CardScript = {
  id: "test.return-then-search",
  effectPrompt: ({ prompt, seat, frame }) =>
    frame.stepState
      ? prompt.selectCards({ seat, zone: "deck", min: 0, max: 3, reason: "search" })
      : null,
  effectValidateStepState: (s, f, data) =>
    data.last === s.players[f.controller].deck.at(-1) && data.last !== undefined,
  effectExecute({ ops, seat, s, answer, result, frame }) {
    if (!frame.stepState) {
      const id = s.players[seat].bench[0]!.id;
      ops.board.leavePlay({ seat, id }, "deck_bottom");
      return ops.flow.setStepState({ last: s.players[seat].deck.at(-1) });
    }
    const cards = answer?.kind === "cards" ? answer.cards : [];
    ops.zones.move({ seat, from: "deck", to: "hand", cards });
    ops.flow.shuffle(seat);
    ops.flow.complete(result(cards.length));
  },
};
function pendingSearch(take: number) {
  const g = duel({
    A: [attacker(search), basic("reserve"), tool, energy],
    B: [basic("rival")],
    bench: { A: [1] },
    scripts: [search],
    tape: [order(49 - take)],
  });
  g.act({ kind: "tool", card: g.hand(0), target: 1 });
  g.act({ kind: "attach", card: g.hand(0), target: 1 });
  const before = g.s.players.A;
  const h = before.bench[0]!;
  const group = [h.layers[0]!.card, ...h.attachments.map((a) => a.card)];
  g.act(hit);
  return { g, before, group };
}

test.each([0, 3])(
  "a returned group is privately searchable before the single shuffle (take %i)",
  (take) => {
    const { g, before, group } = pendingSearch(take);
    expect(g.s.players.A.deck).toEqual([...before.deck, ...group]);
    expect(g.s.players.A.deckEpoch).toBe(before.deckEpoch);
    expect(g.s.events.filter((e) => e.type === "deckShuffled")).toEqual([]);
    const prompt = g.prompt("A");
    expect(prompt).toMatchObject({ min: 0, max: 3, zone: "deck" });
    expect(prompt.options).toHaveLength(49);
    for (const o of observers.slice(1))
      expect(readMatch(g.s, o, g.scripts)).toMatchObject({
        prompt: null,
        viewing: null,
        promptMeta: null,
      });
    g.audit();
    g.decide("A", {
      kind: "select_cards",
      cards: take ? prompt.options.slice(-take).map(String) : [],
    });
    const after = g.s.players.A;
    expect(after.deckEpoch).toBe(before.deckEpoch + 1);
    expect(after.hand).toEqual([...before.hand, ...group.slice(0, take)]);
    expect(after.deck).toEqual([...before.deck, ...group.slice(take)]);
    expect(g.s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
    expect(g.s.events.some((e) => e.type === "knockout" || e.type === "cardsDiscarded")).toBe(
      false,
    );
    g.audit();
  },
);

test("only the searching player can distinguish taking the returned host from taking its tool", () => {
  function select(offset: number) {
    const { g, group } = pendingSearch(1);
    const card = g.prompt("A").options.at(offset - group.length)!;
    g.decide("A", { kind: "select_cards", cards: [String(card)] });
    expect(g.s.players.A.hand.at(-1)).toBe(group[offset]);
    g.audit();
    return observers.map((o) => readMatch(g.s, o, g.scripts));
  }
  const [owner, ...others] = select(0);
  const [alternate, ...publicViews] = select(1);
  expect(owner).not.toEqual(alternate);
  expect(others).toEqual(publicViews);
});
