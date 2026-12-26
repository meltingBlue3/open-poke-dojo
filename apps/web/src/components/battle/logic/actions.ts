import type { Action, SeatId } from "@open-poke-dojo/engine";
import type { ProjectedEntityShape } from "../../../utils/battleHud";
import { actionSource, type CardAction } from "@open-poke-dojo/engine";
import { getEntityAtSlot, type BattlePlayerView, type BoardInteractionMode } from "./models";

/** Exhaustive action-kind labeler verifying every Action["kind"] is supported by the UI. */
export function describeActionKind(kind: Action["kind"]): string {
  switch (kind) {
    case "play":
      return "放置基础宝可梦";
    case "attach":
      return "附着能量";
    case "attach_batch":
      return "批量附着能量";
    case "evolve":
      return "进化";
    case "tool":
      return "装备宝可梦道具";
    case "role":
      return "作为特殊用途附着";
    case "stadium":
      return "打出竞技场";
    case "use_stadium":
      return "使用竞技场";
    case "trainer":
      return "使用训练家卡";
    case "ability":
      return "发动宝可梦特性";
    case "card_action":
      return "发动卡牌效果";
    case "assemble":
      return "组合 V-UNION";
    case "discard_self":
      return "主动弃置此卡";
    case "retreat":
      return "撤退";
    case "attack":
      return "宣告攻击";
    case "pass":
      return "结束回合";
    default: {
      const _exhaustive: never = kind;
      return String(_exhaustive);
    }
  }
}

export function actionSourceSlots(actions: readonly Action[]): number[] {
  return [
    ...new Set(
      actions.flatMap((a) => {
        if (a.kind !== "card_action") return [];
        const source = actionSource(a.sourceRef);
        return source && (source.zone === "board" || source.zone === "attachment")
          ? [source.index]
          : [];
      }),
    ),
  ];
}

export function matchingActions(actions: readonly CardAction[], mode: BoardInteractionMode) {
  if (mode.kind !== "card_action") return [];
  return actions.filter((a) => {
    const source = actionSource(a.sourceRef);
    return (
      a.scriptId === mode.scriptId &&
      source?.index === mode.sourceSlot &&
      source.attachment === mode.attachment &&
      (source.zone === "board" || source.zone === "attachment")
    );
  });
}

export function countScriptChoices(actions: readonly CardAction[]) {
  return new Set(actions.map((a) => a.targets?.[1] ?? a.targets?.[0])).size;
}

/**
 * Computes playable hand card refs from legalActions, INCLUDING Rare Candy (`action.candy`).
 */
export function getPlayableHandRefs(legalActions: readonly Action[]): Set<string> {
  const refs = new Set<string>();
  for (const action of legalActions) {
    if (
      action.kind === "play" ||
      action.kind === "attach" ||
      action.kind === "tool" ||
      action.kind === "role" ||
      action.kind === "stadium"
    ) {
      refs.add(action.card);
    } else if (action.kind === "evolve") {
      refs.add(action.card);
      if (action.candy) refs.add(action.candy);
    } else if (action.kind === "trainer" && action.cards[0]) {
      refs.add(action.cards[0]);
    } else if (action.kind === "attach_batch") {
      for (const c of action.cards) refs.add(c);
    }
  }
  return refs;
}

export function getCandyEvolveActions(
  legalActions: readonly Action[],
): Extract<Action, { kind: "evolve" }>[] {
  return legalActions.filter(
    (a): a is Extract<Action, { kind: "evolve" }> => a.kind === "evolve" && Boolean(a.candy),
  );
}

/**
 * Groups all field-targeted actions for a selected hand card without silently overwriting
 * when a single card has multiple distinct action kinds (e.g. evolve + role) on the same target.
 * For Stage 2 cards with multiple Rare Candy copies in hand, deduplicates per target slot.
 */
export function getValidFieldTargetsForHand(
  handRef: string | null,
  legalActions: readonly Action[],
): Map<number, Action[]> {
  const targets = new Map<number, Action[]>();
  if (!handRef) return targets;

  const pushUnique = (slot: number, action: Action) => {
    const list = targets.get(slot) ?? [];
    // Prefer direct evolve over candy evolve if both exist, and collapse identical candy copies
    if (action.kind === "evolve") {
      const existingIdx = list.findIndex((x) => x.kind === "evolve");
      if (existingIdx >= 0) {
        if (!action.candy && list[existingIdx]!.kind === "evolve" && list[existingIdx]!.candy) {
          list[existingIdx] = action;
        }
        return;
      }
    }
    if (
      action.kind === "attach_batch" &&
      list.some((x) => x.kind === "attach" || x.kind === "attach_batch")
    ) {
      return;
    }
    if (!list.some((x) => x.kind === action.kind)) {
      list.push(action);
      targets.set(slot, list);
    }
  };

  for (const action of legalActions) {
    if (
      (action.kind === "attach" ||
        action.kind === "evolve" ||
        action.kind === "tool" ||
        action.kind === "role") &&
      action.card === handRef
    ) {
      pushUnique(action.target, action);
    }
  }
  // Attach batch fallback when standard single attach isn't emitted
  for (const action of legalActions) {
    if (action.kind === "attach_batch" && action.cards.includes(handRef)) {
      pushUnique(action.target, action);
    }
  }
  return targets;
}

/**
 * Only an advertised action marks a source as ready.
 */
export function getAbilityReadySlots(legalActions: readonly Action[]): Set<number> {
  const ready = new Set<number>();
  for (const action of legalActions) {
    if (action.kind === "ability") {
      ready.add(action.target);
    }
  }
  for (const slot of actionSourceSlots(legalActions)) ready.add(slot);
  return ready;
}

export function shouldExitCardActionMode(
  mode: BoardInteractionMode,
  commandPending: boolean,
  scriptActionCount: number,
  hasRawPrompt: boolean,
): boolean {
  return (
    mode.kind === "card_action" && !commandPending && (scriptActionCount === 0 || hasRawPrompt)
  );
}

export function canSatisfyEnergyCost(
  cost: readonly number[],
  energyUnits: readonly (readonly number[])[],
): boolean {
  if (energyUnits.length < cost.length) return false;
  const used = new Array<boolean>(energyUnits.length).fill(false);
  const visit = (idx: number): boolean => {
    if (idx === cost.length) return true;
    const req = cost[idx]!;
    for (let u = 0; u < energyUnits.length; u += 1) {
      if (used[u]) continue;
      const provides = energyUnits[u]!;
      if (!provides.length) continue;
      if (req !== 11 && !provides.includes(req)) continue;
      used[u] = true;
      if (visit(idx + 1)) return true;
      used[u] = false;
    }
    return false;
  };
  return visit(0);
}

export function getAttackDisabledReason(params: {
  isMyTurn: boolean;
  turn: number;
  firstPlayer: SeatId | null;
  seat: SeatId;
  entity: ProjectedEntityShape;
  attackCost: readonly number[];
}): string {
  const { isMyTurn, turn, firstPlayer, seat, entity, attackCost } = params;
  if (!isMyTurn) return "非己方回合";
  if (turn === 1 && firstPlayer === seat) return "先攻首回禁攻";
  if (entity.cannotAttack) return "受效果限制，本回合无法攻击";
  if (entity.statuses.includes("sleep")) return "睡眠中";
  if (entity.statuses.includes("paralysis")) return "麻痹中";
  if (entity.energyUnits.length < attackCost.length) return "能量不足";
  if (!canSatisfyEnergyCost(attackCost, entity.energyUnits)) return "能量属性不满足";
  return "当前无法使用";
}

export function slotHasContextActions(
  slot: number,
  isSpectator: boolean,
  selfPlayer: BattlePlayerView,
  legalActions: readonly Action[],
): boolean {
  if (isSpectator) return false;
  if (slot === 0) return true;
  const entity = getEntityAtSlot(selfPlayer, slot);
  if (!entity) return false;
  const hasAbility = legalActions.some((a) => a.kind === "ability" && a.target === slot);
  const hasScript = actionSourceSlots(legalActions).includes(slot);
  const hasDiscardSelf = legalActions.some((a) => a.kind === "discard_self" && a.target === slot);
  return hasAbility || hasScript || hasDiscardSelf;
}
