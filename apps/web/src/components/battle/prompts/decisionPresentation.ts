import type { Decision, PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import { presentationReason } from "../presentation";
import { genericOptionLabel, promptSubtitle } from "./promptShared";

export interface DecisionOptionSpec {
  key: string;
  label: string;
  decision: Decision;
}

export type DecisionActionModel =
  | {
      mode: "confirm";
      tone: "default" | "danger";
      primary: DecisionOptionSpec;
      secondary: DecisionOptionSpec;
    }
  | {
      mode: "single";
      action: DecisionOptionSpec;
    }
  | {
      mode: "symmetric";
      layout: "column" | "grid";
      options: readonly DecisionOptionSpec[];
    };

export interface SourceCardExcerpt {
  badge?: string | undefined;
  text: string;
}

export interface DecisionPresentation {
  title: string;
  subtitle: string | null;
  sourceCard: CardPresentation | undefined;
  sourceExcerpt: SourceCardExcerpt | null;
  dangerNotice: string | null;
  actions: DecisionActionModel;
}

const ABILITY_FIRST_REASONS = new Set([
  "optional_named_ability",
  "optional_energy",
  "optional_inspect_bench",
]);

const POSITIVE_CONFIRM_REASONS = new Set([
  "optional_named_ability",
  "optional_search",
  "optional_energy",
  "optional_inspect_bench",
  "optional_effect",
  "optional_draw",
  "return_attachment",
  "optional_stadium_discard",
  "optional_second_ancient",
  "attach_optional",
  "discard_attached_energy",
  "move_optional",
  "transfer_energy",
]);

const ATTACK_EXCERPT_REASONS = new Set([
  "optional_shuffle_source",
  "optional_recoil",
  "lock_attack",
  "second",
]);

const SYMMETRIC_GRID_REASONS = new Set([
  "reroll",
  "designation",
  "blind_hand",
  "discard_top_count",
  "counter_count",
  "counter_amount",
  "heal_count",
  "bench_count",
  "place_prize",
  "optional_recoil",
  "optional_shuffle_source",
]);

const REASON_TITLES: Record<string, string> = {
  optional_effect: "是否发动效果？",
  optional_draw: "是否抽牌？",
  return_attachment: "是否收回能量？",
  optional_stadium_discard: "是否弃置竞技场？",
  optional_shuffle_source: "是否洗回牌库？",
  additional_discard_cost: "支付追加费用",
  optional_recoil: "是否发动追加伤害？",
  optional_second_ancient: "是否继续附着能量？",
  attach_optional: "是否附着能量？",
  discard_attached_energy: "是否弃置附着能量？",
  move_optional: "是否移动能量？",
  transfer_energy: "是否转移能量？",
  reroll: "硬币重掷判定",
  designation: "硬币结果指定",
  recover_hand_or_deck: "选择回收方式",
  lock_attack: "选择招式",
  second: "选择招式",
  blind_hand: "选择对手背面手牌",
  discard_top_count: "选择弃置张数",
  counter_count: "选择指示物数量",
  counter_amount: "选择指示物数量",
  heal_count: "选择回复数量",
  bench_count: "选择备战数量",
  choose_revealed_basic: "选择基础宝可梦",
  place_prize: "选择奖赏卡位置",
  borrow: "选择借用卡牌",
  dream: "选择上场宝可梦",
  h: "选择卡牌去向",
  switch: "选择换上场的宝可梦",
  discard_energy: "选择弃置的能量",
  trigger: "选择优先结算效果",
  check: "训练家检查判定",
};

function isAbilityTriggered(
  reason: string | undefined,
  sourceCard: CardPresentation | undefined,
): boolean {
  if (!reason) return false;
  if (ABILITY_FIRST_REASONS.has(reason)) return sourceCard?.category !== "trainer";
  if (reason === "optional_search") {
    return (
      !sourceCard || (sourceCard.category === "pokemon" && sourceCard.abilitiesSummary.length > 0)
    );
  }
  return false;
}

function resolvePokemonExcerpt(
  card: CardPresentation,
  reason: string | undefined,
  isAbility: boolean,
): SourceCardExcerpt {
  const singleAbility = card.abilitiesSummary.length === 1 ? card.abilitiesSummary[0] : undefined;
  const textAttacks = card.attacksSummary.filter((a) => a.text);
  const singleAttack = textAttacks.length === 1 ? textAttacks[0] : undefined;

  if (isAbility && singleAbility) {
    return {
      badge: `特性 · ${singleAbility.name}`,
      text: singleAbility.text || "点击卡图放大查看完整说明",
    };
  }
  if (reason && ATTACK_EXCERPT_REASONS.has(reason)) {
    return singleAttack
      ? { badge: `招式 · ${singleAttack.name}`, text: singleAttack.text }
      : { text: "点击卡图放大查看完整效果" };
  }
  if (singleAbility && textAttacks.length === 0) {
    return {
      badge: `特性 · ${singleAbility.name}`,
      text: singleAbility.text || "点击卡图放大查看完整说明",
    };
  }
  if (card.abilitiesSummary.length === 0 && singleAttack) {
    return { badge: `招式 · ${singleAttack.name}`, text: singleAttack.text };
  }
  return { text: "点击卡图放大查看完整效果" };
}

function resolveSourceExcerpt(
  sourceCard: CardPresentation | undefined,
  reason: string | undefined,
  isAbility: boolean,
): SourceCardExcerpt | null {
  if (!sourceCard) return null;
  if (sourceCard.category === "trainer") {
    return sourceCard.trainerText ? { text: sourceCard.trainerText } : null;
  }
  if (sourceCard.category === "energy") {
    return sourceCard.energyText ? { text: sourceCard.energyText } : null;
  }
  return resolvePokemonExcerpt(sourceCard, reason, isAbility);
}

function resolveDecisionTitle(
  prompt: PlayerPrompt,
  reason: string | undefined,
  sourceCard: CardPresentation | undefined,
  isAbility: boolean,
): string {
  if (isAbility) {
    const singleAbility =
      sourceCard?.abilitiesSummary.length === 1 ? sourceCard.abilitiesSummary[0] : undefined;
    return singleAbility ? `发动特性「${singleAbility.name}」？` : "发动特性？";
  }
  if (reason === "optional_search") return "是否发动效果？";
  if (reason && Object.hasOwn(REASON_TITLES, reason)) return REASON_TITLES[reason]!;
  return prompt.kind === "resolve" ? "效果裁定" : "选择效果分支";
}

function decisionForOption(prompt: PlayerPrompt, opt: string | number, idx: number): Decision {
  return prompt.kind === "resolve"
    ? { kind: "resolve", index: idx }
    : {
        kind: "choose_option",
        option: typeof opt === "number" ? opt : Number(opt) || idx,
      };
}

function resolveDynamicOptionLabel(
  prompt: PlayerPrompt,
  opt: string | number,
  idx: number,
  reason: string | undefined,
  seat: SeatId,
  envelope: BattleViewEnvelope,
  catalog: BattleCatalog,
  isAbility: boolean,
): string {
  const selfActive = envelope.view.players[seat].active;
  const liveActive = selfActive && !("faceDown" in selfActive) ? selfActive : null;
  if (prompt.kind === "resolve" && reason === "discard_energy" && liveActive) {
    const attPrint = liveActive.attachments[Number(opt)];
    if (attPrint && catalog[attPrint]?.name) return catalog[attPrint]!.name;
    return `能量 #${Number(opt) + 1}`;
  }
  if (prompt.kind === "resolve" && reason === "second" && String(opt) !== "decline" && liveActive) {
    const moveName = catalog[liveActive.print]?.attacksSummary.find(
      (a) => a.id === String(opt),
    )?.name;
    if (moveName) return moveName;
  }
  const stadiumName = envelope.view.stadium
    ? catalog[envelope.view.stadium.print]?.name
    : undefined;
  return genericOptionLabel(prompt, opt, idx, reason, stadiumName, { isAbility, catalog });
}

function findBinaryOptions(prompt: PlayerPrompt): {
  zero: { opt: string | number; idx: number };
  one: { opt: string | number; idx: number };
} | null {
  if (prompt.kind !== "choose_option" || prompt.options.length !== 2) return null;
  const zeroIdx = prompt.options.findIndex((o) => Number(o) === 0);
  const oneIdx = prompt.options.findIndex((o) => Number(o) === 1);
  if (zeroIdx < 0 || oneIdx < 0) return null;
  return {
    zero: { opt: prompt.options[zeroIdx]!, idx: zeroIdx },
    one: { opt: prompt.options[oneIdx]!, idx: oneIdx },
  };
}

function resolveActionModel(params: {
  prompt: PlayerPrompt;
  reason: string | undefined;
  seat: SeatId;
  envelope: BattleViewEnvelope;
  catalog: BattleCatalog;
  benchSize: number;
  isAbility: boolean;
}): DecisionActionModel {
  const { prompt, reason, seat, envelope, catalog, benchSize, isAbility } = params;
  const labelOf = (opt: string | number, idx: number) =>
    resolveDynamicOptionLabel(prompt, opt, idx, reason, seat, envelope, catalog, isAbility);

  if (
    reason === "additional_discard_cost" &&
    prompt.options.length === 1 &&
    Number(prompt.options[0]) === 1
  ) {
    const opt = prompt.options[0]!;
    return {
      mode: "single",
      action: { key: "pay", label: labelOf(opt, 0), decision: decisionForOption(prompt, opt, 0) },
    };
  }

  const binary = findBinaryOptions(prompt);
  if (binary && reason === "optional_shuffle_source" && benchSize === 0) {
    return {
      mode: "confirm",
      tone: "danger",
      secondary: {
        key: "stay",
        label: "留在场上",
        decision: decisionForOption(prompt, binary.zero.opt, binary.zero.idx),
      },
      primary: {
        key: "shuffle-loss",
        label: "洗回牌库（将判负）",
        decision: decisionForOption(prompt, binary.one.opt, binary.one.idx),
      },
    };
  }

  if (binary && reason && POSITIVE_CONFIRM_REASONS.has(reason)) {
    return {
      mode: "confirm",
      tone: "default",
      primary: {
        key: "confirm",
        label: labelOf(binary.one.opt, binary.one.idx),
        decision: decisionForOption(prompt, binary.one.opt, binary.one.idx),
      },
      secondary: {
        key: "decline",
        label: labelOf(binary.zero.opt, binary.zero.idx),
        decision: decisionForOption(prompt, binary.zero.opt, binary.zero.idx),
      },
    };
  }

  const layout: "column" | "grid" =
    reason && SYMMETRIC_GRID_REASONS.has(reason) ? "grid" : "column";
  return {
    mode: "symmetric",
    layout,
    options: prompt.options.map((opt, idx) => ({
      key: `${String(opt)}-${idx}`,
      label: labelOf(opt, idx),
      decision: decisionForOption(prompt, opt, idx),
    })),
  };
}

export function resolveDecisionPresentation(
  prompt: PlayerPrompt,
  seat: SeatId,
  envelope: BattleViewEnvelope,
  catalog: BattleCatalog,
): DecisionPresentation {
  const reason = presentationReason(prompt, envelope);
  const benchSize = envelope.view.players[seat].bench.length;
  const sourcePrint = envelope.view.promptMeta?.sourcePrint ?? envelope.view.staging.at(-1)?.print;
  const sourceCard = sourcePrint ? catalog[sourcePrint] : undefined;
  const isAbility = isAbilityTriggered(reason, sourceCard);
  const stadiumName = envelope.view.stadium
    ? catalog[envelope.view.stadium.print]?.name
    : undefined;
  const dangerNotice =
    reason === "optional_shuffle_source" && benchSize === 0
      ? "己方备战区为空，若选择洗回牌库将立即判负。"
      : null;

  return {
    title: resolveDecisionTitle(prompt, reason, sourceCard, isAbility),
    subtitle:
      promptSubtitle(prompt, reason, benchSize, { isAbility, stadiumName }) ??
      (prompt.kind === "choose_option" && !reason
        ? sourceCard
          ? "请对照下方卡牌效果，选择要执行的分支"
          : "请选择要执行的效果分支"
        : null),
    sourceCard,
    sourceExcerpt: resolveSourceExcerpt(sourceCard, reason, isAbility),
    dangerNotice,
    actions: resolveActionModel({
      prompt,
      reason,
      seat,
      envelope,
      catalog,
      benchSize,
      isAbility,
    }),
  };
}
