import type { Action, PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { BattleCatalog, ProjectedEntityShape } from "../../utils/battleHud";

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
      return "精神拥抱";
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

export function isEmbraceCard(catalog: BattleCatalog, printId: number): boolean {
  const card = catalog[printId];
  if (!card) return false;
  return card.abilitiesSummary.some(
    (ab) => ab.id === "F0058" || ab.name === "精神拥抱" || ab.text === "embrace",
  );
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

/**
 * Returns true if this mandatory engine prompt is handled directly on the board without a
 * full-screen modal scrim (select_target, allocate_counters, promote, bench select_cards,
 * and Munkidori counter_count popover).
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
  const effectiveReason = prompt.reason ?? envelope.view.promptMeta?.reason;

  if (prompt.kind === "promote") {
    return "战斗宝可梦已离场 · 点击己方高亮备战宝可梦推上战斗场";
  }
  if (prompt.kind === "select_cards" && prompt.zone === "bench") {
    const max = prompt.exact ?? prompt.max;
    return `${prefix || "招式学习器 进化："}点击己方最多 ${max} 只备战宝可梦作为进化目标`;
  }
  if (prompt.kind === "allocate_counters") {
    return `${prefix}在对手高亮备战宝可梦上原位分配伤害指示物`;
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
      case "place_counter":
        return `${prefix}点击对手 1 只高亮宝可梦放置伤害指示物`;
      case "damage_target":
        return `${prefix}点击对手 1 只高亮宝可梦承受招式伤害`;
      case "counter_source":
        return `${prefix || "亢奋脑力："}（1/3）点击己方 1 只带伤宝可梦作为移出来源`;
      case "counter_target":
        return `${prefix || "亢奋脑力："}（2/3）点击对手 1 只宝可梦作为接收目标`;
      default:
        return `${prefix}点击棋盘上高亮的宝可梦作为目标`;
    }
  }
  return `${prefix}请在棋盘上完成选择`;
}

export interface TurnQuotaItem {
  id: "attach" | "supporter" | "retreat" | "play_stadium" | "use_stadium";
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
  const hasStadium = Boolean(view.stadium);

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
    mk("play_stadium", "置场", "置", Boolean(selfPlayer.stadiumPlayed)),
    mk(
      "use_stadium",
      "用场",
      "用",
      Boolean(selfPlayer.stadiumUsed),
      undefined,
      !hasStadium ? "场上暂无竞技场" : undefined,
    ),
  ];
}
