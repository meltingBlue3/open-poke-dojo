import type { ProjectedEntityShape } from "../../../utils/battleHud";
import type { CardPresentation } from "@open-poke-dojo/ui";
import {
  borrowedAttackSource,
  actionSource,
  type CardAction,
  type Action,
} from "@open-poke-dojo/engine";
import type { BattleBoardOverlaysProps } from "./overlayTypes";

export function getFieldContextActions(
  {
    envelope,
    legalActions,
    catalog,
    scriptActions,
  }: Pick<BattleBoardOverlaysProps, "envelope" | "legalActions" | "catalog" | "scriptActions">,
  slot: number,
  entity: ProjectedEntityShape,
  card: CardPresentation,
) {
  const view = envelope.view;
  const isSelfActive = slot === 0;
  const slotAttacks = isSelfActive
    ? legalActions.filter((a): a is Extract<Action, { kind: "attack" }> => a.kind === "attack")
    : [];
  const toolAttacks = view.stadium?.toolsSuppressed
    ? []
    : entity.attachments.flatMap((print, i) =>
        entity.roles[i] === "pokemon_tool" ? (catalog[print]?.attacksSummary ?? []) : [],
      );
  const attackSlots = [...card.attacksSummary, ...toolAttacks];
  const knownAttackIds = new Set(attackSlots.map((a) => a.id));
  const fallbackAttacks = slotAttacks
    .filter((a) => !knownAttackIds.has(a.attack))
    .map((a) => {
      const borrowed = borrowedAttackSource(a.attack);
      if (borrowed) {
        const print = borrowed.print;
        const found = catalog[print]?.attacksSummary.find((s) => s.id === borrowed.slot);
        if (found)
          return { ...found, id: a.attack, name: catalog[print]!.name + " · " + found.name };
      }
      const lookupPrints = [
        ...entity.forms.flat(),
        ...entity.attachments,
        ...(view.stadium ? [view.stadium.print] : []),
      ];
      for (const pid of lookupPrints) {
        const found = catalog[pid]?.attacksSummary.find((s) => s.id === a.attack);
        if (found) return found;
      }
      return { id: a.attack, name: a.attack, cost: [] as number[], damage: 0, text: "" };
    });
  const allAttackSlots = [...attackSlots, ...fallbackAttacks];
  const slotAbilities = legalActions.filter(
    (a): a is Extract<Action, { kind: "ability" }> => a.kind === "ability" && a.target === slot,
  );
  const buttons = new Map<string, CardAction[]>();
  for (const action of scriptActions) {
    const source = actionSource(action.sourceRef);
    if (
      !source ||
      source.index !== slot ||
      (source.zone !== "board" && source.zone !== "attachment")
    )
      continue;
    const key = action.sourceRef + "/" + action.scriptId;
    const list = buttons.get(key) ?? [];
    list.push(action);
    buttons.set(key, list);
  }
  const slotDiscardSelf = legalActions.find((a) => a.kind === "discard_self" && a.target === slot);
  const assembleActions = isSelfActive
    ? legalActions.filter((a): a is Extract<Action, { kind: "assemble" }> => a.kind === "assemble")
    : [];

  const abilityName = (action: Extract<Action, { kind: "ability" }>) => {
    const print =
      action.attachment === undefined ? card.printId : entity.attachments[action.attachment];
    const face = print === undefined ? undefined : catalog[print];
    return face?.abilitiesSummary.find((a) => a.id === action.slot)?.name ?? action.slot;
  };
  return {
    isSelfActive,
    slotAttacks,
    allAttackSlots,
    slotAbilities,
    buttons,
    slotDiscardSelf,
    assembleActions,
    abilityName,
  };
}
export type FieldContextActions = ReturnType<typeof getFieldContextActions>;

export function getRetreatDisabledReason(
  { isMyTurn, selfPlayer }: Pick<BattleBoardOverlaysProps, "isMyTurn" | "selfPlayer">,
  entity: ProjectedEntityShape,
) {
  const isAsleepOrParalyzed = Boolean(
    entity.statuses.includes("sleep") || entity.statuses.includes("paralysis"),
  );

  const retreatDisabledReason = !isMyTurn
    ? "非己方回合"
    : selfPlayer.bench.length === 0
      ? "备战区为空"
      : selfPlayer.retreated
        ? "本回合已撤退"
        : entity.cannotRetreat
          ? "受效果限制无法撤退"
          : isAsleepOrParalyzed
            ? "睡眠/麻痹中"
            : "能量不足以撤退";
  return retreatDisabledReason;
}
