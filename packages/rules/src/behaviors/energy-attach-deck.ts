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

function fireBenchTargets(): CardScript {
  const hosts = (s: ScriptState, seat: SeatId) => s.players[seat].bench;
  const cap = (s: ScriptState, seat: SeatId) => Math.min(3, hosts(s, seat).length);
  const targets = (s: ScriptState, seat: SeatId, d: Record<string, unknown>) =>
    Array.isArray(d.targets) &&
    d.targets.length > 0 &&
    d.targets.length <= cap(s, seat) &&
    new Set(d.targets).size === d.targets.length &&
    d.targets.every((id) => hosts(s, seat).some((h) => h.id === id));
  return {
    id: "std.fire-to-chosen-bench",
    effectPrompt({ s, seat, frame, prompt }) {
      const d = frame.stepState?.kind === "behavior" && frame.stepState.data;
      if (!d)
        return cap(s, seat)
          ? prompt.choose({
              values: Array.from({ length: cap(s, seat) + 1 }, (_, i) => i),
              reason: "bench_count",
            })
          : null;
      if (typeof d.count === "number")
        return prompt.selectGroup({ seat, zone: "bench", count: d.count, reason: "attach" });
      const h = hosts(s, seat).find((h) => Array.isArray(d.targets) && h.id === d.targets[0])!;
      return prompt.selectCards({
        seat,
        zone: "deck",
        reason: "basic_energy",
        min: 0,
        max: 1,
        revealAllToActor: true,
        confirmEmpty: true,
        filter: (c) =>
          basicType(s, c) === Energy.Fire && canAttachEnergy(s, h, definition(s, c), "deck"),
      });
    },
    effectExecute({ s, seat, frame, answer, ops, result }) {
      if (answer?.kind === "option" && answer.option > 0)
        return ops.flow.setStepState({ count: answer.option });
      if (answer?.kind === "entities")
        return ops.flow.setStepState({ targets: answer.entities, attached: 0 });
      const d = frame.stepState?.kind === "behavior" && frame.stepState.data;
      if (d && Array.isArray(d.targets)) {
        const first = d.targets[0];
        const id = hosts(s, seat).find((h) => h.id === first)!.id,
          c = answer?.kind === "cards" && answer.cards[0];
        const attached = Number(d.attached) + (c ? ops.board.attach({ seat, id }, c, "deck") : 0);
        if (d.targets.length > 1)
          return ops.flow.setStepState({ targets: d.targets.slice(1), attached });
        ops.flow.shuffle(seat);
        return ops.flow.complete(result(attached));
      }
      ops.flow.shuffle(seat);
      ops.flow.complete(result(0));
    },
    effectValidateStepState(s, f, d) {
      if ("count" in d)
        return (
          Object.keys(d).length === 1 &&
          typeof d.count === "number" &&
          Number.isInteger(d.count) &&
          d.count >= 1 &&
          d.count <= cap(s, f.controller)
        );
      return (
        Object.keys(d).length === 2 &&
        Array.isArray(d.targets) &&
        Number.isInteger(d.attached) &&
        Number(d.attached) >= 0 &&
        Number(d.attached) + d.targets.length <= 3 &&
        targets(s, f.controller, d)
      );
    },
  };
}

const doubleHeadsAttachEnergy: CardScript = {
  id: "std.double-heads-attach-energy",
  effectExecute({ s, frame, ops, result }) {
    const previous = frame.nodes[frame.stepIndex - 1];
    const flips = s.progress.pendingCoin?.rounds.at(-1)?.flips;
    if (previous?.kind !== "coins" || previous.count !== 2 || flips?.length !== 2)
      throw Error("expected two energy coin flips");
    if (flips.every((flip) => flip.adopted))
      ops.flow.pushSubFrame([{ kind: "attach_deck_energy", max: 1 }, { kind: "shuffle_deck" }]);
    else ops.flow.complete(result(0));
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
  fireBenchTargets(),
  doubleHeadsAttachEnergy,
];
