import { board, pokemon, type CardScript, type InPlayEntityRecord } from "@open-poke-dojo/engine";
import { makeLookTopPickScript } from "./combinators.js";

const damagedOrCondition = (h: InPlayEntityRecord) =>
  h.damageCounters > 0 || !!(h.conditions.poison || h.conditions.burn || h.conditions.exclusive);

const center: CardScript = {
  id: "std.heal-and-clear-conditions",
  canExecuteEffect: (s, seat) => board(s.players[seat]).some(damagedOrCondition),
  effectPrompt: ({ seat, prompt }) =>
    prompt.selectEntities({ seat, reason: "heal", filter: damagedOrCondition }),
  effectExecute({ seat, ops, answer, result }) {
    if (answer?.kind !== "entity") return ops.flow.complete(result(0));
    const target = { seat, id: answer.entity };
    const healed = ops.board.heal(target, 60);
    ops.board.clearConditions(target);
    ops.flow.complete(result(healed));
  },
};

const draw: CardScript = {
  id: "std.draw-two-if-ten",
  effectExecute({ s, seat, ops, result }) {
    const n = s.players[seat].hand.length >= 10 ? ops.zones.draw(seat, 2) : 0;
    ops.flow.complete(result(n));
  },
};

const coin: CardScript = {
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

const fluorite: CardScript = {
  id: "std.heal-tera-team",
  effectExecute({ s, seat, ops, result }) {
    let healed = 0;
    for (const target of board(s.players[seat]))
      if (pokemon(s, target).ruleTags?.includes("tera"))
        healed += ops.board.heal({ seat, id: target.id }, target.damageCounters * 10);
    ops.flow.complete(result(healed));
  },
};

const lotto = makeLookTopPickScript({
  id: "std.top-four-supporters",
  count: 4,
  groups: [
    { min: 0, max: 4, filter: (d) => d.category === "trainer" && d.subtype === "supporter" },
  ],
  remainder: "deck_shuffle",
  reveal: true,
});

export const m719aGeneral: readonly CardScript[] = [center, draw, coin, fluorite, lotto];
