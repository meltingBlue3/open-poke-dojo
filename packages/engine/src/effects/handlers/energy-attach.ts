import {
  deckEnergyHandler,
  energyPromptMeta,
  promptEnergy,
  validateEnergyPlan,
} from "./deck-energy.js";
import { effectEnergyHosts } from "../../choices/filters.js";
import { defineHandler } from "./types.js";

export const energyAttachHandlers = [
  deckEnergyHandler,
  defineHandler("attach_effect_energy", {
    prompt: promptEnergy,
    execute({ m, s, seat, frame: f, prompt, answer: d, result }, n) {
      const p = s.players[seat];
      if (!prompt) {
        m.complete(result(0));
      } else if (d?.kind === "select_cards") {
        const cards = d.cards.map(
          (ref) => p[n.zone][prompt.candidates!.findIndex((c) => c.searchRef === ref)]!,
        );
        const host = effectEnergyHosts(s, seat, n, f.sourceCards[0], f.iterationTarget)[0];
        if (!cards.length) m.complete(result(0));
        else if (n.target === "source" || n.target === "iteration") {
          for (const card of cards) m.attachEffectEnergy(card, host!, n.zone);
          m.complete(result(cards.length, { selectedCards: cards }));
        } else m.prepareEnergy(cards, "attach_effect_energy");
      } else if (d?.kind === "select_target") {
        const attached = m.attachNextEffectEnergy(
          Number(d.target.split("-").at(-1)),
          n.zone,
          n.sameHost,
        );
        if (attached) m.complete(result(attached.length, { selectedCards: attached }));
      } else throw Error("energy selection required");
    },
    validateStepState: validateEnergyPlan,
    projectPromptMeta: energyPromptMeta,
  }),
] as const;
