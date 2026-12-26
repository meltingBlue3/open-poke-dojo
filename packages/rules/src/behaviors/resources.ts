import { attribute, parameters, integer } from "./parameters.js";
import {
  attachmentUnits,
  definition,
  Unresolved,
  type CardScript,
  type ScriptState,
  type ScriptParams,
  type CardInstanceId,
} from "@open-poke-dojo/engine";

function provider(s: ScriptState, params?: ScriptParams) {
  return (id: CardInstanceId) => {
    const def = definition(s, id);
    return def.category === "energy" && !!def.provides?.some((unit) => unit === params?.attribute);
  };
}
const prize: CardScript = {
  id: "resource.reveal_prize",
  validateParams: parameters({ attribute }),
  effectProjectPromptMeta() {
    return { kind: "prize", prizeAction: "reveal" };
  },
  effectPrompt({ s, seat, prompt }) {
    return prompt.choose({
      reason: "reveal_prize",
      values: s.players[seat].prizes.filter((p) => p.card && !p.faceUp).map((p) => p.slot),
    });
  },
  effectExecute({ s, ops, answer, result }, params) {
    const id = answer?.kind === "option" && ops.zones.revealPrize(answer.option);
    ops.flow.complete(result(Number(!!id && provider(s, params)(id))));
  },
};

const discard: CardScript = {
  id: "resource.discard_hand_energy",
  validateParams: parameters({ attribute }),
  effectPrompt({ s, seat, prompt }, params) {
    return prompt.selectCards({
      seat,
      zone: "hand",
      showCandidates: true,
      filter: provider(s, params),
      min: 0,
      max: s.players[seat].hand.length,
      reason: "discard_hand_energy",
    });
  },
  effectExecute({ ops, seat, answer, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    if (cards.length) ops.zones.move({ seat, cards, from: "hand", to: "discard" });
    ops.flow.complete(result(cards.length, { selectedCards: cards }));
  },
};
const lost: CardScript = {
  id: "resource.lost_board_energy",
  validateParams: parameters({ attribute }),
  effectPrompt({ s, seat, prompt }, params) {
    return prompt.selectAttachments({
      seat,
      reason: "lost_board_energy",
      min: 0,
      max: s.config.rules.deckSize,
      filter: (a, host) =>
        attachmentUnits(s, host, a).some((unit) => unit.some((attr) => attr === params?.attribute)),
    });
  },
  effectExecute({ ops, answer, result }) {
    const cards = answer?.kind === "attachments" ? answer.cards : [];
    ops.flow.complete(result(cards.length, { selectedCards: cards }));
  },
};
const top: CardScript = {
  id: "resource.discard_top",
  validateParams: parameters({ count: integer(1, 60) }),
  effectExecute({ s, ops, seat, result }, params) {
    const count = params?.count;
    if (
      typeof count !== "number" ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > s.config.rules.deckSize
    )
      throw new Unresolved("invalid top count");
    const p = s.players[seat],
      cards = p.deck.slice(0, count);
    ops.zones.move({ seat, cards, from: "deck", to: "discard" });
    ops.flow.complete(
      result(
        cards.filter((id) => p.discard.includes(id) && definition(s, id).category === "energy")
          .length,
      ),
    );
  },
};
export const resourceScripts: readonly CardScript[] = [prize, discard, lost, top];
