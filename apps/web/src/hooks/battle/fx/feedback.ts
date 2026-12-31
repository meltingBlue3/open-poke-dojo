import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope, ProjectedEvent } from "@open-poke-dojo/protocol";
import type { CardPresentation } from "@open-poke-dojo/ui";
import type { DamageFloatBadge } from "../../../components/battle/BattleFieldCard";
import { asLiveEntity } from "../../../components/battle/battleTypes";
import type { BattleCatalog } from "../../../utils/battleHud";
import type { DamageTarget, Slot } from "./transition";

export function resolveAttackTitle(
  catalog: BattleCatalog,
  print: string | undefined,
  attackId: string,
  fallback: string,
): string {
  const card = print ? catalog[print] : undefined;
  return card?.attacksSummary.find((a) => a.id === attackId)?.name ?? fallback;
}

export interface OpponentSpotlightState {
  key: string;
  card: CardPresentation;
  tag: string;
  title: string;
  sub?: string;
}

export interface CoinFlipFxState {
  key: string;
  seat: SeatId;
  flips: boolean[];
  card?: CardPresentation;
}

export interface SlotHpSnapshot {
  print: string;
  damage: number;
}

function subtypeLabel(card: CardPresentation): string | undefined {
  if (card.category === "trainer") {
    switch (card.subtype) {
      case "supporter":
        return "支援者";
      case "item":
        return "物品";
      case "pokemon_tool":
        return "宝可梦道具";
      case "stadium":
        return "竞技场";
      default:
        return "训练家";
    }
  }
  return undefined;
}

function opponentNotice(
  ev: BattleViewEnvelope["recentEvents"][number],
  key: string,
  catalog: BattleCatalog,
  activePrint?: string,
): OpponentSpotlightState | undefined {
  if ((ev.type === "trainerUsed" || ev.type === "cardsRevealed") && ev.prints.length > 0) {
    const card = catalog[ev.prints[0]!];
    if (!card) return;
    const sub = ev.prints.length > 1 ? `共 ${ev.prints.length} 张卡牌` : subtypeLabel(card);
    return {
      key,
      card,
      tag: ev.type === "trainerUsed" ? "对手使用" : "对手展示",
      title: card.name,
      ...(sub ? { sub } : {}),
    };
  }
  if (ev.type !== "attack" && ev.type !== "attackCopied") return;
  const print = ev.print ?? activePrint;
  const card = print ? catalog[print] : undefined;
  if (!card) return;
  const title = resolveAttackTitle(catalog, print, ev.attack, card.name);
  return { key, card, tag: "对手招式", title, sub: card.name };
}

export function extractIncrementalBattleFx(params: {
  newEvents: readonly BattleViewEnvelope["recentEvents"][number][];
  seat: SeatId;
  envelope: BattleViewEnvelope;
  catalog: BattleCatalog;
  prevDamageMap: Map<string, SlotHpSnapshot> | null;
  nextDamageMap: Map<string, SlotHpSnapshot>;
  sameSeat: boolean;
  damageTargets?: ReadonlyMap<ProjectedEvent, DamageTarget>;
  seqKey: string;
}): {
  spotlight: OpponentSpotlightState | null;
  coinFlip: CoinFlipFxState | null;
  floats: Record<string, DamageFloatBadge>;
  departingFloats: Partial<Record<Slot, DamageFloatBadge>>;
} {
  const { newEvents, seat, envelope, catalog, prevDamageMap, nextDamageMap, sameSeat, seqKey } =
    params;
  const oppSeat: SeatId = seat === "A" ? "B" : "A";
  const oppPlayer = envelope.view.players[oppSeat];
  const oppActive = asLiveEntity(oppPlayer.active);

  let spotlight: OpponentSpotlightState | null = null;
  let coinFlip: CoinFlipFxState | null = null;
  const floats: Record<string, DamageFloatBadge> = {};
  const departingFloats: Partial<Record<Slot, DamageFloatBadge>> = {};
  const liveDamage = new Map<Slot, number>();
  const departingDamage = new Map<Slot, number>();

  newEvents.forEach((ev, idx) => {
    if (ev.type === "coinFlipped" && ev.flips.length > 0) {
      const card = ev.print !== undefined ? catalog[ev.print] : undefined;
      coinFlip = {
        key: `${seqKey}-coin-${idx}`,
        seat: ev.seat,
        flips: ev.flips,
        ...(card ? { card } : {}),
      };
    }

    if (ev.type === "damage" && ev.D6 > 0) {
      const owner: "self" | "opp" = ev.seat === seat ? "self" : "opp";
      const slot = ev.target === "active" ? 0 : ev.bench + 1;
      const target = params.damageTargets?.get(ev) ?? {
        at: `${owner}:${slot}` as Slot,
        departing: false,
      };
      const totals = target.departing ? departingDamage : liveDamage;
      const total = (totals.get(target.at) ?? 0) + ev.D6;
      totals.set(target.at, total);
      const badge: DamageFloatBadge = {
        key: `${seqKey}-dmg-${idx}`,
        text: `-${total}`,
      };
      if (target.departing) departingFloats[target.at] = badge;
      else floats[target.at] = badge;
    }

    if (ev.seat === oppSeat) {
      spotlight =
        opponentNotice(ev, `${seqKey}-spot-${idx}`, catalog, oppActive?.print) ?? spotlight;
    }
  });

  // Also capture HP / damage-counter deltas (e.g. script effects, checkup)
  // A transition with mapped hits has also realigned both public fields to
  // the new observer. Private hands and references do not participate.
  if ((sameSeat || params.damageTargets) && prevDamageMap) {
    nextDamageMap.forEach((curr, slotKey) => {
      if (floats[slotKey]) return;
      const prev = prevDamageMap.get(slotKey);
      if (!prev || prev.print !== curr.print) return;
      const delta = curr.damage - prev.damage;
      if (delta > 0) {
        floats[slotKey] = { key: `${seqKey}-hp-${slotKey}`, text: `-${delta}` };
      } else if (delta < 0) {
        floats[slotKey] = { key: `${seqKey}-heal-${slotKey}`, text: `+${-delta}`, heal: true };
      }
    });
  }

  return { spotlight, coinFlip, floats, departingFloats };
}
