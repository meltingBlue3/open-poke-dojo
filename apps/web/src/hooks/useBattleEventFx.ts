import { useEffect, useRef, useState } from "react";
import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { CardPresentation } from "@open-poke-dojo/ui";
import type { DamageFloatBadge } from "../components/battle/BattleFieldCard";
import { asLiveEntity } from "../components/battle/battleTypes";
import type { BattleCatalog } from "../utils/battleHud";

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
  print: number;
  damage: number;
}

export function captureBoardDamageMap(
  envelope: BattleViewEnvelope,
  seat: SeatId,
  catalog: BattleCatalog,
): Map<string, SlotHpSnapshot> {
  const map = new Map<string, SlotHpSnapshot>();
  const oppSeat: SeatId = seat === "A" ? "B" : "A";
  const sides: readonly { owner: "self" | "opp"; s: SeatId }[] = [
    { owner: "self", s: seat },
    { owner: "opp", s: oppSeat },
  ];
  for (const { owner, s } of sides) {
    const pl = envelope.view.players[s];
    const active = asLiveEntity(pl.active);
    if (active) {
      const maxHp = active.maxHp ?? catalog[active.print]?.hp ?? active.hp;
      map.set(`${owner}:0`, { print: active.print, damage: Math.max(0, maxHp - active.hp) });
    }
    pl.bench.forEach((mon, idx) => {
      const live = asLiveEntity(mon);
      if (!live) return;
      const maxHp = live.maxHp ?? catalog[live.print]?.hp ?? live.hp;
      map.set(`${owner}:${idx + 1}`, { print: live.print, damage: Math.max(0, maxHp - live.hp) });
    });
  }
  return map;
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

export function extractIncrementalBattleFx(params: {
  newEvents: readonly BattleViewEnvelope["recentEvents"][number][];
  seat: SeatId;
  envelope: BattleViewEnvelope;
  catalog: BattleCatalog;
  prevDamageMap: Map<string, SlotHpSnapshot> | null;
  nextDamageMap: Map<string, SlotHpSnapshot>;
  sameSeat: boolean;
  seqKey: string;
}): {
  spotlight: OpponentSpotlightState | null;
  coinFlip: CoinFlipFxState | null;
  floats: Record<string, DamageFloatBadge>;
} {
  const { newEvents, seat, envelope, catalog, prevDamageMap, nextDamageMap, sameSeat, seqKey } =
    params;
  const oppSeat: SeatId = seat === "A" ? "B" : "A";
  const oppPlayer = envelope.view.players[oppSeat];
  const oppActive = asLiveEntity(oppPlayer.active);

  let spotlight: OpponentSpotlightState | null = null;
  let coinFlip: CoinFlipFxState | null = null;
  const floats: Record<string, DamageFloatBadge> = {};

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
      floats[`${owner}:${slot}`] = {
        key: `${seqKey}-dmg-${idx}`,
        text: `-${ev.D6}`,
      };
    }

    if (ev.seat === oppSeat) {
      if ((ev.type === "trainerUsed" || ev.type === "cardsRevealed") && ev.prints.length > 0) {
        const card = catalog[ev.prints[0]!];
        if (card) {
          const sub = ev.prints.length > 1 ? `共 ${ev.prints.length} 张卡牌` : subtypeLabel(card);
          spotlight = {
            key: `${seqKey}-spot-${idx}`,
            card,
            tag: ev.type === "trainerUsed" ? "对手使用" : "对手展示",
            title: card.name,
            ...(sub ? { sub } : {}),
          };
        }
      } else if (ev.type === "attack") {
        const card = oppActive ? catalog[oppActive.print] : undefined;
        if (card) {
          const atk = card.attacksSummary.find((a) => a.id === ev.attack);
          spotlight = {
            key: `${seqKey}-spot-${idx}`,
            card,
            tag: "对手招式",
            title: atk?.name ?? card.name,
            sub: card.name,
          };
        }
      }
    }
  });

  // Also capture HP / damage-counter deltas (e.g. Embrace, Munkidori, Dragapult counters, checkup)
  if (sameSeat && prevDamageMap) {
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

  return { spotlight, coinFlip, floats };
}

export function useBattleEventFx(
  envelope: BattleViewEnvelope | null,
  seat: SeatId,
  catalog: BattleCatalog,
  animationSpeed: "standard" | "fast",
) {
  const [spotlight, setSpotlight] = useState<OpponentSpotlightState | null>(null);
  const [coinFlip, setCoinFlip] = useState<CoinFlipFxState | null>(null);
  const [damageFloats, setDamageFloats] = useState<Record<string, DamageFloatBadge>>({});

  const seenRef = useRef<{
    matchId: string;
    seat: SeatId;
    obsVersion: number;
    eventCount: number;
    damageMap: Map<string, SlotHpSnapshot>;
  } | null>(null);
  const spotTimerRef = useRef<number | null>(null);
  const coinTimerRef = useRef<number | null>(null);
  const floatTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (spotTimerRef.current !== null) window.clearTimeout(spotTimerRef.current);
      if (coinTimerRef.current !== null) window.clearTimeout(coinTimerRef.current);
      if (floatTimerRef.current !== null) window.clearTimeout(floatTimerRef.current);
    };
  }, []);

  const matchId = envelope?.matchId ?? "";
  const obsVersion = envelope?.observerVersion ?? -1;
  const eventCount = envelope?.recentEvents.length ?? 0;

  useEffect(() => {
    if (!envelope) {
      seenRef.current = null;
      setSpotlight(null);
      setCoinFlip(null);
      setDamageFloats({});
      return;
    }

    const nextDamageMap = captureBoardDamageMap(envelope, seat, catalog);
    const prev = seenRef.current;

    // First mount for a matchId: seed baseline without replaying historical events
    if (!prev || prev.matchId !== matchId) {
      seenRef.current = { matchId, seat, obsVersion, eventCount, damageMap: nextDamageMap };
      setSpotlight(null);
      setCoinFlip(null);
      setDamageFloats({});
      return;
    }

    const newEvents =
      eventCount > prev.eventCount ? envelope.recentEvents.slice(prev.eventCount) : [];
    const sameSeat = prev.seat === seat;
    const seqKey = `${obsVersion}-${eventCount}`;

    const {
      spotlight: nextSpot,
      coinFlip: nextCoin,
      floats: nextFloats,
    } = extractIncrementalBattleFx({
      newEvents,
      seat,
      envelope,
      catalog,
      prevDamageMap: prev.damageMap,
      nextDamageMap,
      sameSeat,
      seqKey,
    });

    seenRef.current = { matchId, seat, obsVersion, eventCount, damageMap: nextDamageMap };

    if (nextSpot) {
      setSpotlight(nextSpot);
      if (spotTimerRef.current !== null) window.clearTimeout(spotTimerRef.current);
      spotTimerRef.current = window.setTimeout(
        () => setSpotlight(null),
        animationSpeed === "fast" ? 800 : 1600,
      );
    }

    if (nextCoin) {
      setCoinFlip(nextCoin);
      if (coinTimerRef.current !== null) window.clearTimeout(coinTimerRef.current);
      coinTimerRef.current = window.setTimeout(
        () => setCoinFlip(null),
        animationSpeed === "fast" ? 1300 : 2400,
      );
    }

    if (Object.keys(nextFloats).length > 0) {
      setDamageFloats(nextFloats);
      if (floatTimerRef.current !== null) window.clearTimeout(floatTimerRef.current);
      floatTimerRef.current = window.setTimeout(
        () => setDamageFloats({}),
        animationSpeed === "fast" ? 460 : 920,
      );
    }
  }, [envelope, matchId, seat, obsVersion, eventCount, catalog, animationSpeed]);

  return { spotlight, coinFlip, damageFloats };
}
