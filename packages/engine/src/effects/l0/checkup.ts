import { collectActiveScripts } from "../../behaviors/active.js";
import { readView } from "../../behaviors/view.js";
import { other, type SeatId } from "../../domain/content.js";
import type { InPlayEntityId } from "../../domain/identity.js";
import type { Position, InPlayEntityRecord } from "../../state/model.js";
import { board, pokemon, remainingHP } from "../../state/queries.js";
import { Unresolved } from "../../modifiers/rules.js";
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
  const reactions = collectActiveScripts(s, "wouldSurviveLethalHit").filter(({ source, script }) =>
    script.wouldSurviveLethalHit!(readView({ ...source, target: e, full: hit.full })),
  );
  const tool = effectiveTools(s, e).find((a) =>
    reactions.some(({ source }) => source.card === a.card),
  );
  const protectedHit =
    guard?.target === e.id &&
    guard.turn === s.players[s.current].personalTurns &&
    guard.seat === s.current;
  const native = reactions.some(({ source }) => source.zone !== "attachment");
  if (protectedHit) delete s.progress.locks.survival;
  if (!native && !protectedHit && !tool) {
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
  const s = tx.s;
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
    if (checkupSeat(tx, t, step)) return true;
    t.index++;
    t.flips = [];
    delete t.instance;
  }
  return false;
}

function checkupSeat(tx: EngineTx, t: CheckupTask, step: number) {
  const s = tx.s;
  const seat = t.index === 0 ? s.current : other(s.current),
    e = s.players[seat].active!,
    c = e.conditions,
    x = c.exclusive;
  if (step === 1 && c.poison) checkupPoison(tx, seat, e, c.poison.counters);
  if (step === 2 && checkupBurn(tx, t, seat, e)) return true;
  if (
    step === 3 &&
    x?.kind === "sleep" &&
    (!t.instance || t.instance === x.id) &&
    checkupSleep(tx, t, e, x)
  )
    return true;
  if (step === 4 && seat === s.current && x?.kind === "paralysis") c.exclusive = null;
  return false;
}

function checkupPoison(tx: EngineTx, seat: SeatId, e: InPlayEntityRecord, base: number) {
  let total = base;
  for (const { poisonCountersDelta: delta = 0 } of adjustments(tx.s, e, "poison")) {
    if (!Number.isSafeInteger(delta) || !Number.isSafeInteger(total + delta))
      throw new Unresolved("invalid poison adjustment");
    total += delta;
  }
  if (!Number.isSafeInteger(e.damageCounters + total)) throw new Unresolved("poison overflow");
  if (total > 0) counters(tx, seat, total);
}

function checkupBurn(tx: EngineTx, t: CheckupTask, seat: SeatId, e: InPlayEntityRecord) {
  const s = tx.s,
    c = e.conditions;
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
        adjustments(s, e, "burn").some((r) => r.blockBurnCure) ||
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

function checkupSleep(tx: EngineTx, t: CheckupTask, e: InPlayEntityRecord, x: Sleep) {
  const s = tx.s,
    c = e.conditions;
  t.instance = x.id;
  const minimum = Math.max(1, ...adjustments(s, e, "sleep").map((a) => a.sleepCoins ?? 1));
  const count = Math.max(x.coinsRequired, minimum);
  while (t.flips.length < count) {
    t.flips.push(checkupFlip(tx, "sleep", count, t.flips.length));
    if (s.config.rules.granular && t.flips.length < count) {
      pause(tx, t);
      return true;
    }
  }
  const required = Math.max(x.headsRequired, minimum),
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

function adjustments(
  s: Position,
  target: InPlayEntityRecord,
  step: "poison" | "sleep" | "burn" | "followup",
) {
  const targetSeat = s.instances[target.layers.at(-1)!.card]!.owner;
  const hasAbility = queryEffectiveAbilities(s, target).length > 0;
  return collectActiveScripts(s, "onCheckupStep").flatMap(
    ({ source, script }) =>
      script.onCheckupStep!(readView({ ...source, target, targetSeat, step, hasAbility })) ?? [],
  );
}

function checkupAbilityCounters(tx: EngineTx) {
  const s = tx.s;
  const hosts = [s.current, other(s.current)].flatMap((targetSeat) =>
    board(s.players[targetSeat]).map((target) => ({
      targetSeat,
      target,
      hasAbility: queryEffectiveAbilities(s, target).length > 0,
    })),
  );
  for (const { source, script } of collectActiveScripts(s, "onCheckupStep")) {
    for (const host of hosts) {
      const changes = script.onCheckupStep!(
        readView({ ...source, ...host, step: "counters" as const }),
      );
      if (
        changes?.counters &&
        !checkTarget(tx, host.target, { source: "ability", controller: source.seat })
      )
        countersOn(tx, host.targetSeat, host.target, changes.counters);
    }
  }
}
function sleepFollowups(tx: EngineTx, unawakened: InPlayEntityId[]) {
  const s = tx.s;
  const effects = [s.current, other(s.current)].flatMap((seat) => {
    const e = s.players[seat].active!,
      x = e.conditions.exclusive;
    if (!unawakened.includes(e.id) || x?.kind !== "sleep") return [];
    const changes = adjustments(s, e, "followup");
    return [
      {
        seat,
        e,
        instance: x.id,
        heal: changes.some((r) => r.healOnSleep),
        nightmare: changes.reduce((n, r) => n + (r.opponentCounters ?? 0), 0),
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
      counters(tx, other(seat), nightmare);
    }
  }
}
