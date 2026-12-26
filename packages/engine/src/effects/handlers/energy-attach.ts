import { attachmentOps, flowOps } from "../operations.js";
import {
  deckEnergyHandler,
  energyPromptMeta,
  promptEnergy,
  validateEnergyPlan,
} from "./deck-energy.js";
import { effectEnergyHosts } from "../../choices/filters.js";
import { defineHandler } from "./types.js";
import { selectedCards } from "./shared.js";

export const energyAttachHandlers = Object.freeze([
  deckEnergyHandler,
  defineHandler("attach_effect_energy", {
    prompt: promptEnergy,
    execute({ tx, s, seat, frame: f, prompt, answer: d, result }, n) {
      if (!prompt) {
        flowOps.complete(tx, result(0));
      } else if (d?.kind === "select_cards") {
        const cards = selectedCards(s, seat, prompt, d);
        const host = effectEnergyHosts(s, seat, n, f.sourceCards[0], f.iterationTarget)[0];
        if (!cards.length) flowOps.complete(tx, result(0));
        else if (n.target === "source" || n.target === "iteration") {
          for (const card of cards) attachmentOps.attachEffectEnergy(tx, card, host!, n.zone);
          flowOps.complete(tx, result(cards.length, { selectedCards: cards }));
        } else attachmentOps.prepareEnergy(tx, cards, "attach_effect_energy");
      } else if (d?.kind === "select_target") {
        const attached = attachmentOps.attachNextEffectEnergy(
          tx,
          Number(d.target.split("-").at(-1)),
          n.zone,
          n.sameHost,
        );
        if (attached) flowOps.complete(tx, result(attached.length, { selectedCards: attached }));
      } else throw Error("energy selection required");
    },
    validateStepState: validateEnergyPlan,
    projectPromptMeta: energyPromptMeta,
  }),
] as const);
