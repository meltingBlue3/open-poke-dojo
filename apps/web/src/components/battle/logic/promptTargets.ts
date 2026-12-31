import type { PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope, PromptMeta } from "@open-poke-dojo/protocol";
import type { BattleCatalog, ProjectedEntityShape } from "../../../utils/battleHud";
import { getEntityAtSlot, type BattlePlayerView } from "./models";

export interface ResolvedBoardTarget {
  owner: "self" | "opp";
  slot: number;
  targetRef: string;
  mon: ProjectedEntityShape | null;
  label: string;
}

function resolveColonTarget(
  catalog: BattleCatalog,
  targetRef: string,
  seat: SeatId,
  selfPlayer: BattlePlayerView,
  oppPlayer: BattlePlayerView,
): ResolvedBoardTarget | null {
  const colonMatch = /^(A|B):(active|bench):(\d+)$/.exec(targetRef);
  if (!colonMatch) return null;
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
function resolveDashOwner(
  catalog: BattleCatalog,
  envelope: BattleViewEnvelope,
  seat: SeatId,
  oppSeat: SeatId,
  selfPlayer: BattlePlayerView,
  oppPlayer: BattlePlayerView,
  slot: number,
  forceOpponentBench: boolean,
): boolean {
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

  return targetsOpponent;
}
function resolveDashTarget(
  catalog: BattleCatalog,
  targetRef: string,
  seat: SeatId,
  envelope: BattleViewEnvelope,
  oppSeat: SeatId,
  selfPlayer: BattlePlayerView,
  oppPlayer: BattlePlayerView,
  forceOpponentBench: boolean,
): ResolvedBoardTarget | null {
  const dashMatch = /^(A|B)-\d+-(\d+)$/.exec(targetRef);
  if (!dashMatch) return null;
  const slot = Number(dashMatch[2]);
  const targetsOpponent = resolveDashOwner(
    catalog,
    envelope,
    seat,
    oppSeat,
    selfPlayer,
    oppPlayer,
    slot,
    forceOpponentBench,
  );
  const owner: "self" | "opp" = targetsOpponent ? "opp" : "self";
  const mon = getEntityAtSlot(owner === "self" ? selfPlayer : oppPlayer, slot);
  const slotName = slot === 0 ? "战斗场" : `备战位 ${slot}`;
  const name = mon ? (catalog[mon.print]?.name ?? `卡牌 #${mon.print}`) : "";
  const label = mon
    ? `${owner === "opp" ? "对手" : "我方"} ${slotName} · ${name}（剩余 HP ${mon.hp}）`
    : `${owner === "opp" ? "对手" : "我方"} ${slotName}`;
  return { owner, slot, targetRef, mon, label };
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

  return (
    resolveColonTarget(catalog, targetRef, seat, selfPlayer, oppPlayer) ??
    resolveDashTarget(
      catalog,
      targetRef,
      seat,
      envelope,
      oppSeat,
      selfPlayer,
      oppPlayer,
      forceOpponentBench,
    )
  );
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
 * Returns true if this prompt should render in the prize picker modal (standard
 * prize take or a choose_option prompt backed by a prize action such as reveal/discard/swap).
 */
export function isPrizePrompt(
  prompt: PlayerPrompt | null | undefined,
  promptMeta?: PromptMeta | null,
): boolean {
  return Boolean(
    prompt &&
    (prompt.kind === "prize" ||
      (prompt.kind === "choose_option" && Boolean(promptMeta?.prizeAction))),
  );
}

/**
 * Parses the 0-based bench index from a `select_cards` prompt targeting `zone === "bench"`.
 */
export function benchIndexFromSearchRef(searchRef: string): number | null {
  const trailing = Number(searchRef.split("-").at(-1));
  return Number.isSafeInteger(trailing) && trailing >= 0 ? trailing : null;
}
