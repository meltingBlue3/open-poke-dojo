import type { Action, PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { CardZoomCollection, CardZoomItem, CardZoomItemGroup } from "@open-poke-dojo/ui";
import {
  buildHudFromProjectedEntity,
  type BattleCatalog,
  type ProjectedEntityShape,
} from "../../utils/battleHud";

import { isEmbraceCard, presentationReason } from "./presentation";
export { getEmbraceAbilityName, isEmbraceCard } from "./presentation";

export type SelectedSubject =
  | { kind: "hand"; ref: string; printId: number }
  | { kind: "field"; owner: "self" | "opp"; slot: number; printId: number }
  | { kind: "stadium"; printId: number }
  | null;

export type BoardInteractionMode =
  | { kind: "idle" }
  | { kind: "context"; slot: number }
  | { kind: "retreat"; selectedDiscard: number[] }
  | { kind: "embrace"; sourceSlot: number }
  | {
      kind: "candy";
      candyRef: string;
      targetSlot: number | null;
      stage2Ref: string | null;
    }
  | {
      kind: "hand_multi_action";
      cardRef: string;
      targetSlot: number;
      actions: Action[];
    };

export type BattlePlayerView = BattleViewEnvelope["view"]["players"]["A"];

export function asLiveEntity(
  entity: BattlePlayerView["active"] | BattlePlayerView["bench"][number] | null | undefined,
): ProjectedEntityShape | null {
  if (!entity || "faceDown" in entity) return null;
  return entity;
}

export function getEntityAtSlot(
  player: BattlePlayerView,
  slot: number,
): ProjectedEntityShape | null {
  return slot === 0 ? asLiveEntity(player.active) : asLiveEntity(player.bench[slot - 1]);
}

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
    case "embrace":
      return "弃牌区附能";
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

export function findEmbraceSourceSlots(
  selfPlayer: BattlePlayerView,
  catalog: BattleCatalog,
): number[] {
  const slots: number[] = [];
  const active = asLiveEntity(selfPlayer.active);
  if (active && isEmbraceCard(catalog, active.print)) slots.push(0);
  selfPlayer.bench.forEach((mon, idx) => {
    const live = asLiveEntity(mon);
    if (live && isEmbraceCard(catalog, live.print)) slots.push(idx + 1);
  });
  return slots;
}

export function countDiscardBasicPsychic(
  selfPlayer: BattlePlayerView,
  catalog: BattleCatalog,
): number {
  let count = 0;
  for (const printId of selfPlayer.discard) {
    const card = catalog[printId];
    if (card && card.category === "energy" && card.basic !== false && card.attribute === 5) {
      count += 1;
    }
  }
  return count;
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
 * Returns own board slots that currently have an activatable manual ability or Embrace.
 */
export function getAbilityReadySlots(
  legalActions: readonly Action[],
  selfPlayer: BattlePlayerView,
  catalog: BattleCatalog,
): Set<number> {
  const ready = new Set<number>();
  for (const action of legalActions) {
    if (action.kind === "ability") {
      ready.add(action.target);
    }
  }
  if (legalActions.some((a) => a.kind === "embrace")) {
    for (const slot of findEmbraceSourceSlots(selfPlayer, catalog)) {
      ready.add(slot);
    }
  }
  return ready;
}

export interface RetreatEnergyOption {
  attIdx: number;
  printId: number;
  units: number;
  selected: boolean;
  canToggle: boolean;
}

export interface RetreatAnalysis {
  requiredCost: number;
  isFree: boolean;
  energyOptions: RetreatEnergyOption[];
  selectedUnits: number;
  matchedDiscard: number[] | null;
  legalBenchSlots: Set<number>;
  singleDiscardPreset: number[] | null;
  findActionForBenchSlot: (fieldSlot: number) => Extract<Action, { kind: "retreat" }> | null;
}

function canonicalDiscardKey(indices: readonly number[]): string {
  return [...indices].sort((a, b) => a - b).join(",");
}

export function analyzeRetreatState(
  retreatActions: readonly Extract<Action, { kind: "retreat" }>[],
  activeEntity: ProjectedEntityShape | null,
  selectedDiscard: readonly number[],
): RetreatAnalysis {
  const uniqueDiscardMap = new Map<string, number[]>();
  for (const act of retreatActions) {
    const sorted = [...act.discard].sort((a, b) => a - b);
    uniqueDiscardMap.set(canonicalDiscardKey(sorted), sorted);
  }
  const uniqueDiscardSets = Array.from(uniqueDiscardMap.values());
  const isFree = uniqueDiscardMap.has("");

  const energyUnitFor = (attIdx: number): number => {
    const projected = activeEntity?.attachmentEnergyUnits?.[attIdx];
    if (projected !== undefined) return projected;
    const role = activeEntity?.roles[attIdx];
    return role === "basic_energy" || role === "special_energy" ? 1 : 0;
  };

  const requiredCost =
    activeEntity?.retreatCost !== undefined
      ? activeEntity.retreatCost
      : isFree
        ? 0
        : uniqueDiscardSets[0]
          ? uniqueDiscardSets[0].reduce((sum, idx) => sum + energyUnitFor(idx), 0)
          : 0;

  const selectedSet = new Set(selectedDiscard);
  const selectedKey = canonicalDiscardKey(selectedDiscard);
  const matchedDiscard = isFree ? [] : (uniqueDiscardMap.get(selectedKey) ?? null);

  const selectedUnits = selectedDiscard.reduce((sum, idx) => sum + energyUnitFor(idx), 0);

  const energyOptions: RetreatEnergyOption[] = [];
  if (activeEntity) {
    activeEntity.attachments.forEach((printId, attIdx) => {
      const units = energyUnitFor(attIdx);
      if (units <= 0) return;
      const isSelected = selectedSet.has(attIdx);
      const canExtend =
        isSelected ||
        uniqueDiscardSets.some(
          (set) => set.includes(attIdx) && selectedDiscard.every((s) => set.includes(s)),
        );
      energyOptions.push({
        attIdx,
        printId,
        units,
        selected: isSelected,
        canToggle: canExtend,
      });
    });
  }

  const legalBenchSlots = new Set<number>();
  if (matchedDiscard !== null) {
    const key = canonicalDiscardKey(matchedDiscard);
    for (const act of retreatActions) {
      if (canonicalDiscardKey(act.discard) === key) {
        legalBenchSlots.add(act.bench + 1);
      }
    }
  }

  const singleDiscardPreset =
    !isFree && uniqueDiscardSets.length === 1 && uniqueDiscardSets[0]!.length > 0
      ? uniqueDiscardSets[0]!
      : null;

  const findActionForBenchSlot = (fieldSlot: number) => {
    if (matchedDiscard === null || fieldSlot < 1) return null;
    const key = canonicalDiscardKey(matchedDiscard);
    return (
      retreatActions.find(
        (a) => a.bench === fieldSlot - 1 && canonicalDiscardKey(a.discard) === key,
      ) ?? null
    );
  };

  return {
    requiredCost,
    isFree,
    energyOptions,
    selectedUnits,
    matchedDiscard,
    legalBenchSlots,
    singleDiscardPreset,
    findActionForBenchSlot,
  };
}

export interface ResolvedBoardTarget {
  owner: "self" | "opp";
  slot: number;
  targetRef: string;
  mon: ProjectedEntityShape | null;
  label: string;
}

export function resolvePromptTarget(
  catalog: BattleCatalog,
  targetRef: string,
  seat: SeatId,
  envelope: BattleViewEnvelope,
  forceOpponentBench = false,
): ResolvedBoardTarget | null {
  const selfPlayer = envelope.view.players[seat];
  const oppSeat: SeatId = seat === "A" ? "B" : "A";
  const oppPlayer = envelope.view.players[oppSeat];

  const colonMatch = /^(A|B):(active|bench):(\d+)$/.exec(targetRef);
  if (colonMatch) {
    const s = colonMatch[1] as SeatId;
    const zone = colonMatch[2];
    const idx = Number(colonMatch[3]);
    const owner: "self" | "opp" = s === seat ? "self" : "opp";
    const slot = zone === "active" ? 0 : idx + 1;
    const mon = getEntityAtSlot(owner === "self" ? selfPlayer : oppPlayer, slot);
    const name = mon ? (catalog[mon.print]?.name ?? "宝可梦") : "宝可梦";
    const hpText = mon ? `（剩余 HP ${mon.hp}）` : "";
    return {
      owner,
      slot,
      targetRef,
      mon,
      label: `${owner === "self" ? "我方" : "对手"} ${slot === 0 ? "战斗场" : `备战 ${slot}`} · ${name}${hpText}`,
    };
  }

  const dashMatch = /^(A|B)-\d+-(\d+)$/.exec(targetRef);
  if (dashMatch) {
    const slot = Number(dashMatch[2]);
    const sides = envelope.view.staging.map((s) => catalog[s.print]?.switchSide);
    const targetSeat = envelope.prompt?.targetSeat ?? envelope.view.promptMeta?.targetSeat;
    const targetsOpponent = targetSeat
      ? targetSeat === oppSeat
      : forceOpponentBench ||
        sides.includes("opponent") ||
        (envelope.view.current === seat &&
          !sides.includes("self") &&
          slot > 0 &&
          oppPlayer.bench.length >= slot &&
          selfPlayer.bench.length < slot);
    const owner: "self" | "opp" = targetsOpponent ? "opp" : "self";
    const mon = getEntityAtSlot(owner === "self" ? selfPlayer : oppPlayer, slot);
    const slotName = slot === 0 ? "战斗场" : `备战位 ${slot}`;
    const name = mon ? (catalog[mon.print]?.name ?? `卡牌 #${mon.print}`) : "";
    const label = mon
      ? `${owner === "opp" ? "对手" : "我方"} ${slotName} · ${name}（剩余 HP ${mon.hp}）`
      : `${owner === "opp" ? "对手" : "我方"} ${slotName}`;
    return { owner, slot, targetRef, mon, label };
  }

  return null;
}

export function shouldExitEmbraceMode(
  mode: BoardInteractionMode,
  commandPending: boolean,
  embraceActionCount: number,
  hasRawPrompt: boolean,
): boolean {
  return mode.kind === "embrace" && !commandPending && (embraceActionCount === 0 || hasRawPrompt);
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
  catalog: BattleCatalog,
): boolean {
  if (isSpectator) return false;
  if (slot === 0) return true;
  const entity = getEntityAtSlot(selfPlayer, slot);
  if (!entity) return false;
  const hasAbility = legalActions.some((a) => a.kind === "ability" && a.target === slot);
  const hasEmbrace =
    isEmbraceCard(catalog, entity.print) && legalActions.some((a) => a.kind === "embrace");
  const hasDiscardSelf = legalActions.some((a) => a.kind === "discard_self" && a.target === slot);
  return hasAbility || hasEmbrace || hasDiscardSelf;
}

export function buildAllocateTargetMap(
  prompt: PlayerPrompt | null | undefined,
  catalog: BattleCatalog,
  seat: SeatId,
  envelope: BattleViewEnvelope,
): Map<string, number> {
  const map = new Map<string, number>();
  if (prompt?.kind !== "allocate_counters") return map;
  prompt.options.forEach((opt, idx) => {
    const resolved = resolvePromptTarget(catalog, String(opt), seat, envelope, true);
    if (resolved) {
      map.set(`${resolved.owner}:${resolved.slot}`, idx);
    }
  });
  return map;
}

export function canPeekBoard(
  rawPrompt: PlayerPrompt | null | undefined,
  activeBoardPrompt: PlayerPrompt | null | undefined,
  controlsLocked: boolean,
): boolean {
  if (!rawPrompt || activeBoardPrompt || controlsLocked) return false;
  return ["select_cards", "prize", "resolve", "overflow", "choose_order", "choose_option"].includes(
    rawPrompt.kind,
  );
}

export function describePeekSummary(
  prompt: PlayerPrompt | null | undefined,
  selectedCount: number,
  catalog: BattleCatalog,
  envelope: BattleViewEnvelope,
): string {
  if (!prompt) return "选择中";
  const reason = presentationReason(prompt, envelope);
  if (reason === "attach_prize_energy") return "选择获得奖赏能量的宝可梦";
  if (prompt.kind === "prize") {
    const exact = prompt.exact ?? 1;
    return `翻开奖赏卡 · 已选 ${selectedCount}/${exact}`;
  }
  if (prompt.kind === "select_cards") {
    const max = prompt.exact ?? prompt.max;
    if (prompt.zone === "hand") {
      const label =
        prompt.filterDesc === "return_pokemon_cost"
          ? "选择要放回牌库的宝可梦"
          : prompt.filterDesc === "swap_hand_deck_top"
            ? "选择与牌库顶互换的手牌"
            : prompt.filterDesc === "lost_cost"
              ? "选择要放逐的手牌"
              : prompt.filterDesc === "item_cost"
                ? "选择要弃置的物品（费用）"
                : prompt.filterDesc === "fire_energy_cost"
                  ? "选择要弃置的火能量"
                  : prompt.filterDesc === "energy_cost"
                    ? "选择要弃置的能量"
                    : prompt.filterDesc === "discard_cost" ||
                        prompt.filterDesc === "discard_hand_cards"
                      ? "选择要弃置的手牌"
                      : "选择手牌";
      return `${label} · 已选 ${selectedCount}/${max}`;
    }
    if (prompt.filterDesc?.startsWith("look_") || prompt.filterDesc === "attach_top_energy")
      return `查看牌库顶 · 已选 ${selectedCount}/${max}`;
    if (prompt.zone === "prizes") return `查看奖赏卡 · 已选 ${selectedCount}/${max}`;
    if (prompt.zone === "field") return `选择场上的卡牌 · 已选 ${selectedCount}/${max}`;
    if (prompt.zone === "attachment")
      return `${prompt.filterDesc === "move_basic_energy" ? "转移附着能量" : "弃置附着能量"} · 已选 ${selectedCount} 张`;
    if (prompt.zone === "discard") return `弃牌区选择 · 已选 ${selectedCount}/${max}`;
    if (prompt.filterDesc === "tag_team") return `检索 TAG TEAM · 已选 ${selectedCount}/${max}`;
    if (prompt.filterDesc === "distinct_pokemon_types")
      return `选择不同属性的宝可梦 · 已选 ${selectedCount}/${max}`;
    if (prompt.filterDesc === "evolve_from_deck")
      return `选择进化卡 · 已选 ${selectedCount}/${max}`;
    return `检索卡牌 · 已选 ${selectedCount}/${max}`;
  }
  if (prompt.kind === "resolve") {
    if (reason === "copy_bench_attack") return "选择己方备战宝可梦的招式";
    if (reason === "copy_attack") return "基因侵入 · 选择要借用的招式";
    if (reason === "borrow") return "检视对手手牌 · 选择借用效果";
    if (reason === "reroll") return "硬币判定 · 决定是否重掷";
    return "效果裁定 · 选择结算选项";
  }
  if (prompt.kind === "overflow") {
    const exact = prompt.exact ?? prompt.max ?? 1;
    return `场上超出上限 · 已选 ${selectedCount}/${exact}`;
  }
  if (prompt.kind === "choose_order") {
    return `调整结算顺序 · 共 ${prompt.options.length} 项`;
  }
  const sourcePrint = envelope.view.promptMeta?.sourcePrint ?? envelope.view.staging.at(-1)?.print;
  const sourceName = sourcePrint ? catalog[sourcePrint]?.name : undefined;
  const choice = reason === "additional_discard_cost" ? "选择是否支付追加费用" : "选择结算选项";
  return sourceName ? `${sourceName} · ${choice}` : choice;
}

/**
 * Returns true if this mandatory engine prompt is handled directly on the board without a
 * full-screen modal scrim (select_target, allocate_counters, promote, bench select_cards,
 * bench overflow, and Munkidori counter_count popover).
 */
export function isBoardDirectPrompt(prompt: PlayerPrompt | null | undefined): boolean {
  if (!prompt) return false;
  if (
    prompt.kind === "select_target" ||
    prompt.kind === "allocate_counters" ||
    prompt.kind === "promote"
  ) {
    return true;
  }
  if (prompt.kind === "select_cards" && prompt.zone === "bench") {
    return true;
  }
  if (prompt.kind === "overflow" && prompt.overflow?.kind === "bench") {
    return true;
  }
  if (prompt.kind === "choose_option" && prompt.reason === "counter_count") {
    return true;
  }
  return false;
}

/**
 * Parses the 0-based bench index from a `select_cards` prompt targeting `zone === "bench"`.
 */
export function benchIndexFromSearchRef(searchRef: string): number | null {
  const trailing = Number(searchRef.split("-").at(-1));
  return Number.isSafeInteger(trailing) && trailing >= 0 ? trailing : null;
}

export function describeBoardPromptTitle(
  prompt: PlayerPrompt,
  envelope: BattleViewEnvelope,
  catalog: BattleCatalog,
): string {
  const sourcePrint = envelope.view.promptMeta?.sourcePrint ?? envelope.view.staging.at(-1)?.print;
  const sourceName = sourcePrint ? catalog[sourcePrint]?.name : undefined;
  const prefix = sourceName ? `${sourceName}：` : "";
  const effectiveReason = presentationReason(prompt, envelope);

  if (prompt.kind === "promote") {
    return "战斗宝可梦已离场 · 点击己方高亮备战宝可梦推上战斗场";
  }
  if (prompt.kind === "select_cards" && prompt.zone === "bench") {
    const max = prompt.exact ?? prompt.max;
    if (prompt.filterDesc === "heal_bench") return `${prefix}选择 ${max} 只备战宝可梦，回复全部HP`;
    if (prompt.filterDesc === "discard_bench") return `${prefix}选择己方 ${max} 只备战宝可梦弃置`;
    return `${prefix || "招式学习器 进化："}点击己方最多 ${max} 只备战宝可梦作为进化目标`;
  }
  if (prompt.kind === "overflow" && prompt.overflow?.kind === "bench") {
    const exact = prompt.exact ?? prompt.max ?? 1;
    return `${prefix || "备战区超出上限："}点击己方 ${exact} 只高亮备战宝可梦将其弃置`;
  }
  if (prompt.kind === "allocate_counters") {
    const hasNonOppBench = prompt.options.some((opt) => {
      const ref = String(opt);
      return (
        /:active:/u.test(ref) ||
        /^(A|B)-\d+-0$/u.test(ref) ||
        (prompt.targetSeat !== undefined && prompt.targetSeat === prompt.seat)
      );
    });
    return hasNonOppBench
      ? `${prefix}在高亮宝可梦上原位分配伤害指示物`
      : `${prefix}在对手高亮备战宝可梦上原位分配伤害指示物`;
  }
  if (prompt.kind === "choose_option" && effectiveReason === "counter_count") {
    return `${prefix || "亢奋脑力："}选择转移的伤害指示物数量`;
  }
  if (prompt.kind === "select_target") {
    switch (effectiveReason) {
      case "switch_opponent":
        return `${prefix}点击对手 1 只高亮备战宝可梦换上战斗场`;
      case "switch_self":
        return `${prefix}点击己方 1 只高亮备战宝可梦换上战斗场`;
      case "return_pokemon":
        return `${prefix}点击己方 1 只高亮宝可梦放回手牌`;
      case "evolve_from_deck_target":
        return `${prefix}点击己方 1 只高亮宝可梦作为进化目标`;
      case "energy_move_target":
        return `${prefix}点击己方 1 只高亮宝可梦接收转移的能量`;
      case "place_counter":
        return `${prefix}点击对手 1 只高亮宝可梦放置伤害指示物`;
      case "attach_energy": {
        const print = envelope.view.promptMeta?.energyPrint;
        return print
          ? `为己方宝可梦附着${catalog[print]?.name ?? "能量"}`
          : prefix + "点击己方高亮宝可梦附着能量";
      }
      case "attach_prize_energy":
        return `${prefix}选择获得奖赏能量的宝可梦`;
      case "damage_target":
        return `${prefix}点击对手 1 只高亮宝可梦承受招式伤害`;
      case "counter_source":
        return `${prefix || "亢奋脑力："}（1/3）点击己方 1 只带伤宝可梦作为移出来源`;
      case "counter_target":
        return `${prefix || "亢奋脑力："}（2/3）点击对手 1 只宝可梦作为接收目标`;
      case "counter_target_all":
        return `${prefix}选择对手 1 只宝可梦接收伤害指示物`;
      default:
        return `${prefix}点击棋盘上高亮的宝可梦作为目标`;
    }
  }
  return `${prefix}请在棋盘上完成选择`;
}

export interface TurnQuotaItem {
  id: "attach" | "supporter" | "retreat";
  label: string;
  status: "available" | "used" | "blocked" | "inactive";
  title: string;
}

/**
 * Computes accurate once-per-turn quotas strictly from the player's public usage flags,
 * never conflating "no matching card in hand" with "quota already used".
 */
export function getTurnQuotaItems(
  selfPlayer: BattlePlayerView,
  view: BattleViewEnvelope["view"],
  seat: SeatId,
  isMyTurn: boolean,
  isMobile: boolean,
): TurnQuotaItem[] {
  const firstTurnRestricted = view.turn === 1 && view.firstPlayer === seat;

  const mk = (
    id: TurnQuotaItem["id"],
    full: string,
    short: string,
    used: boolean,
    blockedReason?: string,
    inactiveReason?: string,
  ): TurnQuotaItem => {
    const label = isMobile ? short : full;
    if (!isMyTurn && view.current !== seat) {
      return { id, label, status: "inactive", title: `${full}：当前为对手回合` };
    }
    if (used) {
      return { id, label, status: "used", title: `${full}：本回合额度已使用` };
    }
    if (blockedReason) {
      return { id, label, status: "blocked", title: `${full}：${blockedReason}` };
    }
    if (inactiveReason) {
      return { id, label, status: "inactive", title: `${full}：${inactiveReason}` };
    }
    return { id, label, status: "available", title: `${full}：本回合额度未使用` };
  };

  return [
    mk("attach", "附能", "能", Boolean(selfPlayer.attached)),
    mk(
      "supporter",
      "支援",
      "支",
      Boolean(selfPlayer.supporterUsed),
      firstTurnRestricted ? "先攻首回合不可使用支援者" : undefined,
    ),
    mk("retreat", "撤退", "退", Boolean(selfPlayer.retreated)),
  ];
}

function formatStageBadge(stage?: string): string | undefined {
  switch (stage) {
    case "basic":
      return "基础";
    case "stage1":
      return "1 阶";
    case "stage2":
      return "2 阶";
    case "vstar":
      return "VSTAR";
    case "vmax":
      return "VMAX";
    case "vunion":
      return "V-UNION";
    case "restored":
      return "复原";
    default:
      return undefined;
  }
}

/**
 * Assembles an ordered, observer-safe card collection for inspecting an in-play Pokémon entity:
 * current top form (including V-UNION sibling parts) -> lower evolution layers (Stage 1 -> Basic)
 * -> attached Pokémon Tools (by Current Role) -> attached Energies & other attachments (by Current Role).
 */
export function buildEntityZoomCollection(params: {
  entity: ProjectedEntityShape;
  owner: "self" | "opp";
  slot: number;
  catalog: BattleCatalog;
  toolsSuppressed: boolean;
  focusPrintId?: number | undefined;
  focusGroup?: CardZoomItemGroup | undefined;
}): CardZoomCollection | null {
  const { entity, owner, slot, catalog, toolsSuppressed, focusPrintId, focusGroup } = params;
  const items: CardZoomItem[] = [];

  // 1. Current top Pokémon form (+ sibling cards in the top layer, e.g. V-UNION parts)
  const topLayerIdx = entity.forms.length - 1;
  const topLayer = topLayerIdx >= 0 ? (entity.forms[topLayerIdx] ?? []) : [];
  const topPrimaryIdx = topLayer.indexOf(entity.print);
  const topCard = catalog[entity.print];
  let skippedPrimaryInTopLayer = false;

  if (topCard) {
    const badge =
      topLayer.length > 1
        ? `组合 ${(topPrimaryIdx >= 0 ? topPrimaryIdx : 0) + 1}/${topLayer.length}`
        : entity.forms.length > 1
          ? (formatStageBadge(topCard.stage) ?? "当前")
          : undefined;
    items.push({
      key: `pokemon-top-${entity.print}`,
      card: topCard,
      group: "pokemon",
      roleLabel: "当前形态",
      ...(badge ? { badge } : {}),
    });
  }

  topLayer.forEach((printId, cardIdx) => {
    if (!skippedPrimaryInTopLayer && printId === entity.print) {
      skippedPrimaryInTopLayer = true;
      return;
    }
    const card = catalog[printId];
    if (!card) return;
    const badge =
      topLayer.length > 1 ? `组合 ${cardIdx + 1}/${topLayer.length}` : formatStageBadge(card.stage);
    items.push({
      key: `pokemon-layer-${topLayerIdx}-${cardIdx}-${printId}`,
      card,
      group: "pokemon",
      roleLabel: "并列形态",
      ...(badge ? { badge } : {}),
    });
  });

  // 2. Lower evolution base layers (from immediately below top down to Basic)
  for (let layerIdx = entity.forms.length - 2; layerIdx >= 0; layerIdx -= 1) {
    const layer = entity.forms[layerIdx] ?? [];
    layer.forEach((printId, cardIdx) => {
      const card = catalog[printId];
      if (!card) return;
      const badge = formatStageBadge(card.stage);
      items.push({
        key: `base-${layerIdx}-${cardIdx}-${printId}`,
        card,
        group: "base",
        roleLabel: "进化底座",
        ...(badge ? { badge } : {}),
      });
    });
  }

  // 3. Attached Pokémon Tools & 4. Attached Energies / other attachments (strictly by Current Role)
  const toolItems: CardZoomItem[] = [];
  const energyItems: CardZoomItem[] = [];

  entity.attachments.forEach((printId, idx) => {
    const card = catalog[printId];
    if (!card) return;
    const role = entity.roles[idx];
    if (role === "pokemon_tool") {
      toolItems.push({
        key: `tool-${idx}-${printId}`,
        card,
        group: "tool",
        roleLabel: "宝可梦道具",
        ...(toolsSuppressed ? { badge: "道具失效" } : {}),
        dimmed: toolsSuppressed,
      });
      return;
    }

    const isEnergyRole = role === "basic_energy" || role === "special_energy";
    const projectedUnits = entity.attachmentEnergyUnits?.[idx];
    const units = projectedUnits !== undefined ? projectedUnits : isEnergyRole ? 1 : 0;

    let roleLabel: string;
    if ((isEnergyRole || units > 0) && card.category !== "energy") {
      roleLabel = "充当能量";
    } else if (role === "basic_energy") {
      roleLabel = "基本能量";
    } else if (role === "special_energy") {
      roleLabel = "特殊能量";
    } else {
      roleLabel = "附着卡";
    }

    energyItems.push({
      key: `energy-${idx}-${printId}`,
      card,
      group: "energy",
      roleLabel,
      ...(units > 0 ? { badge: `提供 ${units} 能` } : {}),
    });
  });

  items.push(...toolItems, ...energyItems);

  if (items.length === 0) return null;

  const hud = buildHudFromProjectedEntity(catalog, entity, false, toolsSuppressed);
  const ownerLabel = owner === "self" ? "我方" : "对手";
  const slotLabel = slot === 0 ? "战斗场" : `备战 ${slot}`;
  const hpSegment = `HP ${hud.remainingHp}/${hud.maxHp}${hud.hpBonus ? ` (+${hud.hpBonus})` : ""}`;
  const retreatCost = entity.retreatCost ?? topCard?.retreat;
  const subtitleParts = [ownerLabel, slotLabel, hpSegment];
  if (retreatCost !== undefined) {
    subtitleParts.push(`撤退 ${retreatCost}`);
  }

  let initialIndex = 0;
  if (focusGroup !== undefined && focusPrintId !== undefined) {
    const exact = items.findIndex(
      (item) => item.group === focusGroup && item.card.printId === focusPrintId,
    );
    if (exact >= 0) {
      initialIndex = exact;
    } else {
      const byGroup = items.findIndex((item) => item.group === focusGroup);
      if (byGroup >= 0) {
        initialIndex = byGroup;
      } else {
        const byPrint = items.findIndex((item) => item.card.printId === focusPrintId);
        if (byPrint >= 0) initialIndex = byPrint;
      }
    }
  } else if (focusGroup !== undefined) {
    const byGroup = items.findIndex((item) => item.group === focusGroup);
    if (byGroup >= 0) initialIndex = byGroup;
  } else if (focusPrintId !== undefined) {
    const byPrint = items.findIndex((item) => item.card.printId === focusPrintId);
    if (byPrint >= 0) initialIndex = byPrint;
  }

  return {
    title: topCard?.name ?? items[0]!.card.name,
    subtitle: subtitleParts.join(" · "),
    items,
    initialIndex,
  };
}
