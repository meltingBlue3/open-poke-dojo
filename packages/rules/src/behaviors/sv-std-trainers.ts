import {
  board,
  definition,
  hasRuleBox,
  other,
  pokemon,
  remainingPrizes,
  type CardScript,
} from "@open-poke-dojo/engine";

const cape: CardScript = {
  id: "rules.luxurious-cape",
  onQueryMaxHp({ s, host, target }) {
    return host && host === target && !hasRuleBox(pokemon(s, host)) ? 100 : 0;
  },
  wouldKnockOut({ s, host, target, victim, byAttackDamage }) {
    if (
      host &&
      host === target &&
      victim !== s.current &&
      byAttackDamage &&
      !hasRuleBox(pokemon(s, host))
    )
      return { prizeDelta: 1 };
  },
};
const lacey: CardScript = {
  id: "rules.lacey-prize-draw",
  effectExecute({ s, seat, ops, result }) {
    ops.flow.complete(
      result(ops.zones.draw(seat, remainingPrizes(s.players[other(seat)]) <= 3 ? 8 : 4)),
    );
  },
};
// These checks use public information only; the following declarative step resolves normally.
function prerequisite(
  id: string,
  canExecuteEffect: NonNullable<CardScript["canExecuteEffect"]>,
): CardScript {
  return {
    id,
    canExecuteEffect,
    effectExecute({ ops, result }) {
      ops.flow.complete(result(0));
    },
  };
}
const hurt: CardScript = {
  id: "rules.potion-one-damaged",
  canExecuteEffect: (s, seat) => board(s.players[seat]).some((h) => h.damageCounters > 0),
  effectPrompt: ({ seat, prompt }) =>
    prompt.selectEntities({ seat, reason: "heal", filter: (h) => h.damageCounters > 0 }),
  effectExecute({ seat, answer, ops, result }) {
    if (answer?.kind !== "entity") throw Error("choose a damaged Pokémon");
    ops.flow.complete(result(ops.board.heal({ seat, id: answer.entity }, 30)));
  },
};
const rivalEnergy = prerequisite(
  "rules.require-opposing-active-energy",
  (s, seat) =>
    !!s.players[other(seat)].active?.attachments.some(
      (a) => a.role === "basic_energy" || a.role === "special_energy",
    ),
);
const sticker = prerequisite("rules.require-discard-basic-energy", (s, seat) =>
  s.players[seat].discard.some((id) => {
    const d = definition(s, id);
    return d.category === "energy" && d.basic;
  }),
);
export const stdTrainerScripts: readonly CardScript[] = [cape, lacey, hurt, rivalEnergy, sticker];
