import {
  board,
  definition,
  evolutionPermission,
  hasRuleBox,
  pokemon,
  type CardScript,
  type ScriptState,
  type InPlayEntityRecord,
  type SeatId,
} from "@open-poke-dojo/engine";

function eligible(s: ScriptState, seat: SeatId, h: InPlayEntityRecord) {
  return (
    pokemon(s, h).basic &&
    s.players[seat].personalTurns > 1 &&
    h.enteredPlayTurn < s.turn &&
    h.evolutionEligibleTurn < s.turn &&
    h.lastEvolvedTurn !== s.turn
  );
}
const tree: CardScript = {
  id: "std.great-tree",
  canExecuteEffect: (s, seat) =>
    s.players[seat].deck.length > 0 && board(s.players[seat]).some((h) => eligible(s, seat, h)),
  effectPrompt({ seat, s, frame, prompt }) {
    const plan = frame.stepState,
      p = s.players[seat];
    if (plan?.kind !== "behavior")
      return prompt.selectEntities({
        seat,
        reason: "evolve_from_deck",
        filter: (h) => eligible(s, seat, h),
      });
    const target = board(p).find((h) => h.id === plan.data.target)!;
    const first = p.deck.find((id) => id === plan.data.first);
    return prompt.selectCards({
      seat,
      zone: "deck",
      confirmEmpty: true,
      min: 0,
      max: 1,
      reason: "evolve_from_deck",
      filter(id) {
        const d = definition(s, id);
        if (d.category !== "pokemon") return false;
        if (first) return d.stage === "stage2" && d.evolvesFrom === definition(s, first).name;
        const permission = evolutionPermission(s, target, d, "deck");
        return d.stage === "stage1" && permission.line && permission.timing;
      },
    });
  },
  effectValidateStepState(s, frame, data) {
    const seat = frame.controller,
      p = s.players[seat],
      target = board(p).find((h) => h.id === data.target);
    if (!target || !eligible(s, seat, target)) return false;
    if (!("first" in data)) return Object.keys(data).length === 1;
    return (
      Object.keys(data).length === 2 &&
      p.deck.some((id) => {
        const d = definition(s, id);
        return (
          id === data.first &&
          d.category === "pokemon" &&
          d.stage === "stage1" &&
          evolutionPermission(s, target, d, "deck").line
        );
      })
    );
  },
  effectExecute({ seat, s, frame, answer, ops, result }) {
    if (answer?.kind === "entity") return ops.flow.setStepState({ target: answer.entity });
    const plan = frame.stepState;
    if (plan?.kind !== "behavior") return ops.flow.complete(result(0));
    const p = s.players[seat],
      target = board(p).find((h) => h.id === plan.data.target)!;
    const cards = answer?.kind === "cards" ? [...answer.cards] : [];
    const first = p.deck.find((id) => id === plan.data.first);
    if (first) cards.unshift(first);
    else if (cards.length) return ops.flow.setStepState({ target: target.id, first: cards[0] });
    const ok = ops.board.evolveChain({ seat, id: target.id }, cards);
    ops.flow.complete(result(ok ? cards.length : 0));
  },
};
export const evolution: readonly CardScript[] = [
  tree,
  {
    id: "std.start-transform",
    canExecuteEffect: (s, seat) =>
      s.players[seat].personalTurns === 1 && s.players[seat].deck.length > 0,
    effectPrompt: ({ seat, s, prompt }) =>
      prompt.selectCards({
        seat,
        zone: "deck",
        confirmEmpty: true,
        min: 0,
        max: 1,
        reason: "search_deck",
        filter(id) {
          const d = definition(s, id);
          return d.category === "pokemon" && d.basic && d.name !== "百变怪";
        },
      }),
    effectExecute({ seat, s, answer, ops, result }) {
      const card = answer?.kind === "cards" ? answer.cards[0] : undefined;
      const ok =
        card &&
        ops.board.replaceInPlace({ seat, id: s.players[seat].active!.id }, card, "deck", "fresh");
      if (!ok) ops.flow.shuffle(seat);
      ops.flow.complete(result(ok ? 1 : 0));
    },
  },
  {
    id: "std.boost-evolution",
    onQueryEvolution: ({ s, seat, host, target }) =>
      host === target && host === s.players[seat].active ? { allowTiming: true } : undefined,
  },
  {
    id: "std.rainbow-dna",
    onQueryEvolution: ({ host, target, from, candidate }) =>
      host === target &&
      from === "hand" &&
      candidate.category === "pokemon" &&
      candidate.evolvesFrom === "伊布" &&
      candidate.ruleTags?.includes("ex")
        ? { allowLine: true }
        : undefined,
  },
  {
    id: "std.deep-memory",
    borrowAttacks: ({ from }) => from === "previous",
  },
  {
    id: "std.memory-spiral",
    borrowAttacks: ({ from, host, user }) => from === "bench" && host === user,
  },
  {
    id: "std.inspiration",
    copyDiscardedTop: (d) => d.category === "pokemon" && !hasRuleBox(d),
  },
];
