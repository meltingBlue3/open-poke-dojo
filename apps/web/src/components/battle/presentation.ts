import type { PlayerPrompt } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { BattleCatalog } from "../../utils/battleHud";

export function presentationReason(prompt: PlayerPrompt, envelope: BattleViewEnvelope) {
  return envelope.view.promptMeta?.reason ?? prompt.reason;
}

function embraceAbility(catalog: BattleCatalog, printId: number | undefined) {
  return printId === undefined
    ? undefined
    : catalog[printId]?.abilitiesSummary.find(
        (ability) => ability.behavior === "embrace" || ability.text === "embrace",
      );
}

export function isEmbraceCard(catalog: BattleCatalog, printId: number): boolean {
  return embraceAbility(catalog, printId) !== undefined;
}

export function getEmbraceAbilityName(catalog: BattleCatalog, printId: number | undefined): string {
  return embraceAbility(catalog, printId)?.name ?? "弃牌区附能特性";
}
