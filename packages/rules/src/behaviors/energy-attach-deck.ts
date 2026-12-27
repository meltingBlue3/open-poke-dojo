import {
  definition,
  type CardScript,
  type RuleContext,
  type ScriptState,
  type SeatId,
  Energy,
  canAttachEnergy,
} from "@open-poke-dojo/engine";
import { makeDistinctDeckAttachScript } from "./combinators.js";
import { basicType } from "./energy-filters.js";

function plan(s: ScriptState, seat: SeatId, data?: Record<string, unknown>) {
  const deck = s.players[seat].deck;
  const first = deck.find((id) => id === data?.first && basicType(s, id) !== undefined);
  const second = deck.find((id) => id === data?.second && basicType(s, id) !== undefined);
  return { first, second };
}

function finish(
  ctx: RuleContext,
  hand?: NonNullable<ReturnType<typeof plan>["first"]>,
  attached = 0,
) {
  const { seat, ops, result } = ctx;
  const moved = hand
    ? ops.zones.move({ seat, from: "deck", to: "hand", cards: [hand], reveal: "public" })
    : 0;
  ops.flow.shuffle(seat, "deck");
  ops.flow.complete(result(moved + attached));
}

const crispin: CardScript = {
  id: "rules.crispin-distinct-basic-energy",
  effectPrompt({ s, seat, prompt, frame }) {
    const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const { first, second } = plan(s, seat, data);
    if (!first)
      return prompt.selectCards({
        seat,
        zone: "deck",
        min: 0,
        max: 1,
        reason: "search_deck",
        filter: (id) => basicType(s, id) !== undefined,
        revealAllToActor: true,
        confirmEmpty: true,
      });
    if (!second)
      return prompt.selectCards({
        seat,
        zone: "deck",
        min: 0,
        max: 1,
        reason: "search_deck",
        filter: (id) => basicType(s, id) !== undefined && basicType(s, id) !== basicType(s, first),
        revealAllToActor: true,
      });
    if (data?.stage === "attach_host")
      return prompt.selectEntities({
        seat,
        reason: "attach_energy",
        filter: (h) => canAttachEnergy(s, h, definition(s, second), "deck"),
      });
    return prompt.selectCards({
      seat,
      zone: "deck",
      min: 1,
      max: 1,
      reason: "crispin_hand",
      filter: (id) => id === first || id === second,
    });
  },
  effectExecute(ctx) {
    const { s, seat, ops, answer, frame } = ctx;
    const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const { first, second } = plan(s, seat, data);
    const picked = answer?.kind === "cards" ? answer.cards[0] : undefined;
    if (!first) {
      if (!picked) return finish(ctx);
      return ops.flow.setStepState({ stage: "pick_second", first: picked });
    }
    if (!second) {
      if (!picked) return finish(ctx, first);
      return ops.flow.setStepState({ stage: "pick_hand", first, second: picked });
    }
    if (data?.stage === "pick_hand") {
      if (picked !== first && picked !== second) throw Error("select one of the searched energies");
      return ops.flow.setStepState({
        stage: "attach_host",
        first: picked,
        second: picked === first ? second : first,
      });
    }
    if (answer?.kind !== "entity") throw Error("missing energy host");
    const moved = ops.zones.move({
      seat,
      from: "deck",
      to: "hand",
      cards: [first],
      reveal: "public",
    });
    const attached = ops.board.attach({ seat, id: answer.entity }, second, "deck");
    finish(ctx, undefined, moved + attached);
  },
  effectValidateStepState(s, f, d) {
    const { first, second } = plan(s, f.controller, d);
    const n = Object.keys(d).length;
    if (d.stage === "pick_second") return n === 2 && !!first;
    return (
      (d.stage === "pick_hand" || d.stage === "attach_host") &&
      n === 3 &&
      !!first &&
      !!second &&
      basicType(s, first) !== basicType(s, second)
    );
  },
};

export const energyAttachDeckScripts: readonly CardScript[] = [
  crispin,
  makeDistinctDeckAttachScript({
    id: "w2.janine",
    attribute: Energy.Darkness,
    cap: 2,
    activeCondition: { kind: "poison" },
  }),
];
