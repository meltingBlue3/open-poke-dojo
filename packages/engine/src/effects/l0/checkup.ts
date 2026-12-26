import { other, type SeatId } from "../../domain/content.js";
import type { InPlayEntityId } from "../../domain/identity.js";
import type { Position, InPlayEntityRecord } from "../../state/model.js";
import { definition, board, pokemon, remainingHP } from "../../state/queries.js";
import { field, Unresolved, has } from "../../modifiers/rules.js";
import type { Task } from "../../resolution/progress.js";
import {
  queryEffectiveAbilities,
  effectiveTools,
  queryEffectiveMaxHP,
} from "../../modifiers/index.js";
import { type EngineTx, pause, beginCoins, emit, roll } from "./core.js";
import { checkTarget } from "./protection.js";
import { interrupt } from "./board.js";
import { detach } from "./attachments.js";
import { countersOn, counters } from "./combat.js";

function consumePendingHit(s: Position) {
  const previous = s.progress.earlierHits?.pop();
  if (previous) s.progress.hit = previous;
  else delete s.progress.hit;
  if (!s.progress.earlierHits?.length) delete s.progress.earlierHits;
}

type CheckupTask = Extract<Task, { kind: "checkup" }>;
type CheckupStadium = ReturnType<typeof definition> | null;
type Sleep = Extract<InPlayEntityRecord["conditions"]["exclusive"], { kind: "sleep" }>;

export function survive(tx: EngineTx) {
  while (tx.s.progress.hit) {
    if (resolveSurvival(tx)) return true;
  }
  return false;
}

function resolveSurvival(tx: EngineTx) {
  const s = tx.s,
    seat = other(s.current),
    hit = s.progress.hit,
    e = board(s.players[seat]).find((x) => x.id === hit?.target);
  consumePendingHit(s);
  if (!e || !hit?.lethal || hit.target !== e.id || remainingHP(s, e) > 0) return false;
  const guard = s.progress.locks.survival;
  const tool = effectiveTools(s, e).find((a) => definition(s, a.card).survivalTool);
  const protectedHit =
    guard?.target === e.id &&
    guard.turn === s.players[s.current].personalTurns &&
    guard.seat === s.current;
  const native = hit.full && has(s, e, "survive");
  if (protectedHit) delete s.progress.locks.survival;
  if (!native && !protectedHit && !(hit.full && tool)) {
    applyKnockoutCounters(tx, seat, e);
    return false;
  }
  return finishSurvival(tx, seat, e, native, protectedHit, tool);
}

function applyKnockoutCounters(tx: EngineTx, seat: SeatId, e: InPlayEntityRecord) {
  const s = tx.s;
  const attacker = s.players[s.current].active;
  if (e === s.players[seat].active && attacker && attacker.id === s.progress.strike?.user) {
    for (const ability of queryEffectiveAbilities(s, e)) {
      if (
        ability.knockoutCounters &&
        !checkTarget(
          tx,
          attacker,
          { source: "ability", controller: seat },
          ability.knockoutCounters,
        )
      )
        countersOn(tx, s.current, attacker, ability.knockoutCounters);
    }
  }
}

function finishSurvival(
  tx: EngineTx,
  seat: SeatId,
  e: InPlayEntityRecord,
  native: boolean,
  protectedHit: boolean,
  tool: InPlayEntityRecord["attachments"][number] | undefined,
) {
  const s = tx.s;
  e.damageCounters = queryEffectiveMaxHP(s, e) / 10 - 1;
  emit(tx, {
    type: "survival",
    target: e.id,
    via: native ? "ability" : protectedHit ? "protection" : "tool",
    remaining: remainingHP(s, e),
  });
  if (!native && !protectedHit && tool) {
    if (s.config.rules.granular) {
      pause(tx, { kind: "survive", seat, target: e.id, tool: tool.id });
      return true;
    }
    detach(tx, e, e.attachments.indexOf(tool));
  }
  return false;
}

export function checkup(
  tx: EngineTx,
  t: Extract<Task, { kind: "checkup" }> = {
    kind: "checkup",
    step: 1,
    index: 0,
    flips: [],
    unawakened: [],
  },
) {
  const s = tx.s,
    stadium = s.stadium && definition(s, s.stadium.card);
  if (t.step === 1 && interrupt(tx, t)) return true;
  while (t.step <= 5) {
    const step = t.step;
    if (step === 5 && t.index === 0) {
      sleepFollowups(tx, t.unawakened);
      checkupAbilityCounters(tx);
      t.index = 2;
    }
    if (t.index === 2) {
      emit(tx, { type: "checkup", step, unawakened: [...t.unawakened] });
      t.index = 0;
      t.step++;
      if (step === 4 && t.unawakened.length && s.config.rules.granular) {
        pause(tx, t);
        return true;
      }
      continue;
    }
    if (checkupSeat(tx, t, step, stadium)) return true;
    t.index++;
    t.flips = [];
    delete t.instance;
  }
  return false;
}

function checkupSeat(tx: EngineTx, t: CheckupTask, step: number, stadium: CheckupStadium) {
  const s = tx.s;
  const seat = t.index === 0 ? s.current : other(s.current),
    e = s.players[seat].active!,
    c = e.conditions,
    x = c.exclusive;
  if (step === 1 && c.poison) counters(tx, seat, c.poison.counters);
  if (step === 2 && checkupBurn(tx, t, seat, e, stadium)) return true;
  if (
    step === 3 &&
    x?.kind === "sleep" &&
    (!t.instance || t.instance === x.id) &&
    checkupSleep(tx, t, e, x, stadium)
  )
    return true;
  if (step === 4 && seat === s.current && x?.kind === "paralysis") c.exclusive = null;
  return false;
}

function checkupBurn(
  tx: EngineTx,
  t: CheckupTask,
  seat: SeatId,
  e: InPlayEntityRecord,
  stadium: CheckupStadium,
) {
  const s = tx.s,
    c = e.conditions,
    rival = other(seat);
  if (!c.burn) return false;
  if (!t.flips.length) {
    counters(tx, seat, c.burn.counters);
    t.flips.push(checkupFlip(tx, "burn", 1, 0));
    t.instance = c.burn.id;
    if (s.config.rules.granular) {
      pause(tx, t);
      return true;
    }
  }
  if (t.instance === c.burn.id) {
    const heads = t.flips[0]!,
      blocked = !!(
        stadium?.burnLock ||
        field(s, rival, "burn_lock") ||
        e.protections?.blockBurnCure ||
        pokemon(s, e).protections?.blockBurnCure
      );
    emit(tx, {
      type: "burnCheck",
      target: e.id,
      turn: s.turn,
      instance: c.burn.id,
      heads,
      blocked,
      cured: heads && !blocked,
    });
    if (heads && !blocked) c.burn = null;
  }
  return false;
}

function checkupSleep(
  tx: EngineTx,
  t: CheckupTask,
  e: InPlayEntityRecord,
  x: Sleep,
  stadium: CheckupStadium,
) {
  const s = tx.s,
    c = e.conditions;
  t.instance = x.id;
  const double = stadium?.forest || has(s, e, "double_sleep"),
    count = Math.max(x.coinsRequired, double ? 2 : 1);
  while (t.flips.length < count) {
    t.flips.push(checkupFlip(tx, "sleep", count, t.flips.length));
    if (s.config.rules.granular && t.flips.length < count) {
      pause(tx, t);
      return true;
    }
  }
  const required = Math.max(x.headsRequired, double ? 2 : 1),
    awake = t.flips.filter(Boolean).length >= required;
  emit(tx, {
    type: "sleepCheck",
    turn: s.turn,
    target: e.id,
    instance: x.id,
    flips: [...t.flips],
    count,
    required,
    awake,
  });
  if (awake) c.exclusive = null;
  else t.unawakened.push(e.id);
  return false;
}

function checkupFlip(tx: EngineTx, purpose: "burn" | "sleep", count: number, index: number) {
  const s = tx.s;
  if (!index) beginCoins(tx, { kind: "coins", count });
  const group = s.progress.pendingCoin!,
    cursor = s.random.cursor,
    raw = roll(tx, purpose);
  group.rounds[0]!.flips.push({ cursor, raw, adopted: raw });
  return raw;
}

function checkupAbilityCounters(tx: EngineTx) {
  const s = tx.s;
  const hosts = [s.current, other(s.current)].flatMap((seat) =>
    board(s.players[seat]).map((e) => ({
      seat,
      e,
      name: pokemon(s, e).name,
      abilities: queryEffectiveAbilities(s, e),
    })),
  );
  for (const source of hosts) {
    if (!source.abilities.some((a) => a.rule === "checkup_counters_on_abilities")) continue;
    for (const host of hosts) {
      if (
        host.abilities.length &&
        host.name !== source.name &&
        !checkTarget(tx, host.e, { source: "ability", controller: source.seat })
      )
        countersOn(tx, host.seat, host.e, 1);
    }
  }
}

function sleepFollowups(tx: EngineTx, unawakened: InPlayEntityId[]) {
  const s = tx.s;
  const effects = [s.current, other(s.current)].flatMap((seat) => {
    const e = s.players[seat].active!,
      x = e.conditions.exclusive;
    if (!unawakened.includes(e.id) || x?.kind !== "sleep") return [];
    return [
      {
        seat,
        e,
        instance: x.id,
        heal: has(s, e, "sleep_heal"),
        nightmare: has(s, e, "nightmare"),
      },
    ];
  });
  if (effects.some((a) => a.heal && effects.some((b) => a.seat !== b.seat && b.nightmare)))
    throw new Unresolved("checkup follow-up order");
  for (const { seat, e, instance, heal, nightmare } of effects) {
    const fact = { type: "sleepFollowup", turn: s.turn, instance, target: e.id } as const;
    if (heal) {
      emit(tx, { ...fact, effect: "heal" });
      e.damageCounters = 0;
    }
    if (nightmare) {
      emit(tx, { ...fact, effect: "nightmare" });
      counters(tx, other(seat), 6);
    }
  }
}
