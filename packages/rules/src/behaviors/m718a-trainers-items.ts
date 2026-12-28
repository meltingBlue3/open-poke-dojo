import {
  board,
  definition,
  other,
  pokemon,
  queryEffectiveBenchLimit,
  type CardInstanceId,
  type CardScript,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";

const bottomBall: CardScript = {
  id: "std.bottom-seven-pokemon",
  canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const pool = s.players[seat].deck.slice(-7),
      seen = !!frame.stepState;
    return prompt.selectCards({
      seat,
      zone: "deck",
      min: 0,
      max: seen ? 1 : 0,
      confirmEmpty: true,
      reason: seen ? "choose_from_bottom" : "inspect_bottom",
      filter: (c) => pool.includes(c) && (!seen || definition(s, c).category === "pokemon"),
    });
  },
  effectExecute({ seat, frame, answer, ops, result }) {
    if (!frame.stepState) return ops.flow.setStepState({ inspected: true });
    const cards = answer?.kind === "cards" ? answer.cards : [];
    const n = ops.zones.move({ seat, from: "deck", to: "hand", cards, reveal: "public" });
    ops.flow.shuffle(seat);
    ops.flow.complete(result(n));
  },
  effectValidateStepState: (s, f, d) =>
    Object.keys(d).length === 1 && d.inspected === true && s.players[f.controller].deck.length > 0,
};
type Eligible = (s: ScriptState, seat: SeatId, card: CardInstanceId) => boolean;
function search(id: string, cap: number, eligible: Eligible, needsOpponent = false): CardScript {
  return {
    id,
    canExecuteEffect: (s, seat) =>
      s.players[seat].deck.length > 0 &&
      (!needsOpponent || board(s.players[other(seat)]).length > 0),
    effectPrompt: ({ s, seat, prompt }) =>
      prompt.selectCards({
        seat,
        zone: "deck",
        min: 0,
        max: cap,
        revealAllToActor: true,
        confirmEmpty: true,
        reason: "search_deck",
        filter: (c) => eligible(s, seat, c),
      }),
    effectExecute({ seat, answer, ops, result }) {
      const cards = answer?.kind === "cards" ? answer.cards : [];
      const moved = ops.zones.move({ seat, from: "deck", to: "hand", cards, reveal: "public" });
      ops.flow.shuffle(seat);
      ops.flow.complete(result(moved));
    },
  };
}
const machine = search("std.search-technical-machines", 3, (s, _, c) => {
  const d = definition(s, c);
  return d.category === "trainer" && d.subtype === "pokemon_tool" && d.name.includes("招式学习器");
});
const buddy = search(
  "std.search-opposing-name",
  1,
  (s, seat, c) => {
    const d = definition(s, c);
    return (
      d.category === "pokemon" &&
      board(s.players[other(seat)]).some((h) => pokemon(s, h).name === d.name)
    );
  },
  true,
);
const bomb = (rival: boolean): CardScript => ({
  id: rival ? "std.two-counters-opponent" : "std.two-counters-own-active",
  effectPrompt: ({ seat, prompt }) =>
    rival ? prompt.selectEntities({ seat: other(seat), reason: "place_counters" }) : null,
  effectExecute({ s, seat, ops, answer, result }) {
    const owner = rival ? other(seat) : seat;
    const id = rival
      ? answer?.kind === "entity"
        ? answer.entity
        : undefined
      : s.players[seat].active?.id;
    const n = id ? ops.board.dealEffectCounters({ seat: owner, id }, 2) : 0;
    ops.flow.complete(result(n));
  },
});
function flutePool(s: ScriptState, seat: SeatId) {
  const p = s.players[seat],
    top = p.deck.slice(0, 5);
  const slots = top.flatMap((c, i) => {
    const d = definition(s, c);
    return d.category === "pokemon" && d.basic ? [i] : [];
  });
  return { room: queryEffectiveBenchLimit(s, seat) - p.bench.length, top, slots };
}
const flute: CardScript = {
  id: "std.reveal-opposing-bench",
  canExecuteEffect: (s, seat) => {
    const { top, room } = flutePool(s, other(seat));
    return top.length > 0 && room > 0;
  },
  effectPrompt({ s, seat, prompt, frame }) {
    if (frame.stepState?.kind !== "behavior") return null;
    const { slots, top } = flutePool(s, other(seat)),
      chosen = frame.stepState.data.slots;
    if (!Array.isArray(chosen)) return null;
    const available = slots.filter((i) => !chosen.includes(i));
    return prompt.choose({
      reason: "choose_revealed_basic",
      values: [0, ...available.map((i) => i + 1)],
      attackNames: ["完成", ...available.map((i) => definition(s, top[i]!).name)],
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    const rival = other(seat),
      { room, slots, top } = flutePool(s, rival);
    if (!frame.stepState) {
      // Reinsert the packet at index zero, unchanged, so only these five faces become public.
      ops.zones.move({
        seat: rival,
        from: "deck",
        to: "deck",
        position: 0,
        cards: top,
        reveal: "public",
      });
      if (!slots.length) {
        ops.flow.shuffle(rival);
        return ops.flow.complete(result(0));
      }
      return ops.flow.setStepState({ slots: [] });
    }
    if (
      frame.stepState.kind !== "behavior" ||
      !Array.isArray(frame.stepState.data.slots) ||
      answer?.kind !== "option"
    )
      throw Error("missing flute choice");
    const chosen = frame.stepState.data.slots.map(Number);
    if (answer.option) chosen.push(answer.option - 1);
    if (answer.option && chosen.length < room && chosen.length < slots.length)
      return ops.flow.setStepState({ slots: chosen });
    const cards = chosen.map((i) => top[i]!);
    const n = cards.length ? ops.board.benchFromZone(rival, "deck", cards) : 0;
    ops.flow.shuffle(rival);
    ops.flow.complete(result(n));
  },
  effectValidateStepState(s, f, d) {
    const { slots, room } = flutePool(s, other(f.controller)),
      a = d.slots;
    return (
      Object.keys(d).length === 1 &&
      Array.isArray(a) &&
      a.length < Math.min(room, slots.length) &&
      new Set(a).size === a.length &&
      a.every((i) => slots.includes(i))
    );
  },
};
export const m718aItems: readonly CardScript[] = [
  bottomBall,
  machine,
  buddy,
  bomb(true),
  bomb(false),
  flute,
];
