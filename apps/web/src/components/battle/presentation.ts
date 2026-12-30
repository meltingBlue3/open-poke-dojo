import type { PlayerPrompt } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { BattleCatalog } from "../../utils/battleHud";

export function presentationReason(prompt: PlayerPrompt, envelope: BattleViewEnvelope) {
  return envelope.view.promptMeta?.reason ?? prompt.reason;
}

export function actionName(catalog: BattleCatalog, print: string | undefined, scriptId: string) {
  const card = print === undefined ? undefined : catalog[print];
  return (
    card?.abilitiesSummary.find((a) => a.behavior === scriptId)?.name ?? card?.name ?? "卡牌效果"
  );
}
