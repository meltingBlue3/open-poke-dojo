import {
  attachmentUnits,
  canAttachEnergy,
  definition,
  Energy,
  other,
  type CardScript,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";

function activeChoices(s: ScriptState, seat: SeatId) {
  const { active, hand } = s.players[seat];
  return hand.filter((id) => {
    const card = definition(s, id);
    return active && card.category === "energy" && canAttachEnergy(s, active, card, "hand");
  });
}
export const energyZoneScripts: readonly CardScript[] = [
  {
    id: "std.energy-exchange-gate",
    canExecuteEffect(s, seat) {
      const host = s.players[other(seat)].active;
      return (
        !!host?.attachments.some((a) => attachmentUnits(s, host, a).length > 0) ||
        activeChoices(s, seat).length > 0
      );
    },
    effectExecute: ({ ops, result }) => ops.flow.complete(result(0)),
  },
  {
    id: "std.attach-hand-to-active",
    effectPrompt({ s, seat, prompt }) {
      const choices = activeChoices(s, seat);
      return choices.length
        ? prompt.selectCards({
            seat,
            zone: "hand",
            min: 1,
            max: 1,
            reason: "attach_energy",
            filter: (c) => choices.includes(c),
          })
        : null;
    },
    effectExecute({ s, seat, ops, answer, result }) {
      const active = s.players[seat].active,
        card = answer?.kind === "cards" ? answer.cards[0] : undefined;
      ops.flow.complete(
        result(active && card ? ops.board.attach({ seat, id: active.id }, card, "hand") : 0),
      );
    },
  },
  {
    id: "std.dig-fighting-energy",
    effectPrompt: ({ seat, prompt, s }) =>
      prompt.selectCards({
        seat,
        zone: "deck",
        min: 0,
        max: 3,
        reason: "search_deck",
        revealAllToActor: true,
        confirmEmpty: true,
        filter: (c) => basicType(s, c) === Energy.Fighting,
      }),
    effectExecute({ ops, seat, answer, result }) {
      const cards = answer?.kind === "cards" ? answer.cards : [];
      if (cards.length) ops.zones.move({ seat, cards, from: "deck", to: "discard" });
      ops.flow.shuffle(seat);
      ops.flow.complete(result(cards.length));
    },
  },
];
