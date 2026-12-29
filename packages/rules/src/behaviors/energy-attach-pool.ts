import {
  board,
  canAttachEnergy,
  definition,
  Energy,
  pokemon,
  type CardInstanceId,
  type CardScript,
  type InPlayEntityRecord,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";

function hosts(s: ScriptState, seat: SeatId, sameBench: boolean | "lightning") {
  return sameBench
    ? s.players[seat].bench
    : board(s.players[seat]).filter((h) => {
        const d = pokemon(s, h);
        return d.basic && d.attribute === Energy.Fighting;
      });
}
function eligible(
  s: ScriptState,
  h: InPlayEntityRecord,
  card: CardInstanceId,
  sameBench: boolean | "lightning",
) {
  const type = basicType(s, card);
  return (
    type !== undefined &&
    (sameBench === "lightning"
      ? type === Energy.Lightning
      : sameBench || type === Energy.Fighting) &&
    canAttachEnergy(s, h, definition(s, card), "discard")
  );
}
function pool(s: ScriptState, seat: SeatId, sameBench: boolean | "lightning") {
  return s.players[seat].discard.filter((c) =>
    hosts(s, seat, sameBench).some((h) => eligible(s, h, c, sameBench)),
  );
}
function pending(
  s: ScriptState,
  seat: SeatId,
  data: Record<string, unknown>,
  sameBench: boolean | "lightning",
) {
  const ids = data.cards;
  if (
    Object.keys(data).length !== 1 ||
    !Array.isArray(ids) ||
    ids.length < 1 ||
    ids.length > 2 ||
    new Set(ids).size !== ids.length
  )
    return undefined;
  const cards = pool(s, seat, sameBench).filter((c) => ids.includes(c));
  if (cards.length !== ids.length) return undefined;
  if (
    sameBench &&
    !hosts(s, seat, true).some((h) => cards.every((c) => eligible(s, h, c, sameBench)))
  )
    return undefined;
  return cards;
}

function attachPool(sameBench: boolean | "lightning"): CardScript {
  return {
    id:
      sameBench === "lightning"
        ? "std.magnetic-charge"
        : sameBench
          ? "std.attach-discard-two-one-bench"
          : "std.attach-discard-fighting-basics",
    canExecuteEffect: (s, seat) => pool(s, seat, sameBench).length > 0,
    effectPrompt({ s, seat, frame, prompt }) {
      const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
      if (d) {
        const cards = pending(s, seat, d, sameBench);
        if (!cards) throw Error("invalid discard attachment selection");
        return prompt.selectEntities({
          seat,
          reason: "attach_energy",
          filter: (h) =>
            hosts(s, seat, sameBench).some((x) => x.id === h.id) &&
            (sameBench
              ? cards.every((c) => eligible(s, h, c, sameBench))
              : eligible(s, h, cards[0]!, false)),
        });
      }
      const cards = pool(s, seat, sameBench);
      if (!cards.length) return null;
      return prompt.selectCards({
        seat,
        zone: "discard",
        reason: "attach_energy",
        min: 1,
        max: 2,
        filter: (c) => cards.includes(c),
      });
    },
    effectExecute({ s, seat, frame, ops, answer, result }) {
      const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
      if (answer?.kind === "cards" && answer.cards.length)
        return ops.flow.setStepState({ cards: answer.cards });
      if (answer?.kind !== "entity" || !d) return ops.flow.complete(result(0));
      const cards = pending(s, seat, d, sameBench);
      if (!cards) throw Error("invalid attachment plan");
      const chosen = sameBench ? cards : cards.slice(0, 1);
      for (const card of chosen)
        if (!ops.board.attach({ seat, id: answer.entity }, card, "discard"))
          throw Error("discard attachment blocked");
      if (!sameBench && cards.length > 1) return ops.flow.setStepState({ cards: cards.slice(1) });
      ops.flow.complete(result(chosen.length));
    },
    effectValidateStepState(s, frame, data) {
      return !!pending(s, frame.controller, data, sameBench);
    },
  };
}

export const energyAttachPoolScripts: readonly CardScript[] = [
  attachPool(true),
  attachPool(false),
  attachPool("lightning"),
];
