import { PrizeMutation } from "./prizes.js";
import { Unresolved, has, field } from "../../modifiers/rules.js";
import { other, type SeatId } from "../../domain/content.js";
import type { InPlayEntityId } from "../../domain/identity.js";
import type { MatchState, InPlayEntityRecord } from "../../state/model.js";
import { definition, pokemon, board, remainingHP } from "../../state/queries.js";
import {
  effectiveTools,
  queryEffectiveAbilities,
  protectsFromAbility,
  queryEffectiveMaxHP,
} from "../../modifiers/index.js";
import type { Task } from "../../resolution/progress.js";

function consumePendingHit(s: MatchState) {
  const previous = s.progress.earlierHits?.pop();
  if (previous) s.progress.hit = previous;
  else delete s.progress.hit;
  if (!s.progress.earlierHits?.length) delete s.progress.earlierHits;
}

type CheckupTask = Extract<Task, { kind: "checkup" }>;
type CheckupStadium = ReturnType<typeof definition> | null;
type Sleep = Extract<InPlayEntityRecord["conditions"]["exclusive"], { kind: "sleep" }>;

export abstract class CheckupMutation extends PrizeMutation {
  abstract interrupt(task: Task): boolean;
  survive() {
    while (this.s.progress.hit) {
      if (this.resolveSurvival()) return true;
    }
    return false;
  }

  private resolveSurvival() {
    const s = this.s,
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
      this.applyKnockoutCounters(seat, e);
      return false;
    }
    return this.finishSurvival(seat, e, native, protectedHit, tool);
  }

  private applyKnockoutCounters(seat: SeatId, e: InPlayEntityRecord) {
    const s = this.s;
    const attacker = s.players[s.current].active;
    if (e === s.players[seat].active && attacker && attacker.id === s.progress.strike?.user) {
      for (const ability of queryEffectiveAbilities(s, e)) {
        if (ability.knockoutCounters && !protectsFromAbility(s, attacker, seat))
          this.countersOn(s.current, attacker, ability.knockoutCounters);
      }
    }
  }

  private finishSurvival(
    seat: SeatId,
    e: InPlayEntityRecord,
    native: boolean,
    protectedHit: boolean,
    tool: InPlayEntityRecord["attachments"][number] | undefined,
  ) {
    const s = this.s;
    e.damageCounters = queryEffectiveMaxHP(s, e) / 10 - 1;
    s.events.push({
      type: "survival",
      target: e.id,
      via: native ? "ability" : protectedHit ? "protection" : "tool",
      remaining: remainingHP(s, e),
    });
    if (!native && !protectedHit && tool) {
      if (s.config.rules.granular) {
        this.pause({ kind: "survive", seat, target: e.id, tool: tool.id });
        return true;
      }
      this.detach(e, e.attachments.indexOf(tool));
    }
    return false;
  }

  checkup(
    t: Extract<Task, { kind: "checkup" }> = {
      kind: "checkup",
      step: 1,
      index: 0,
      flips: [],
      unawakened: [],
    },
  ) {
    const s = this.s,
      stadium = s.stadium && definition(s, s.stadium.card);
    if (t.step === 1 && this.interrupt(t)) return true;
    while (t.step <= 5) {
      const step = t.step;
      if (step === 5 && t.index === 0) {
        this.sleepFollowups(t.unawakened);
        this.checkupAbilityCounters();
        t.index = 2;
      }
      if (t.index === 2) {
        s.events.push({ type: "checkup", step, unawakened: [...t.unawakened] });
        t.index = 0;
        t.step++;
        if (step === 4 && t.unawakened.length && s.config.rules.granular) {
          this.pause(t);
          return true;
        }
        continue;
      }
      if (this.checkupSeat(t, step, stadium)) return true;
      t.index++;
      t.flips = [];
      delete t.instance;
    }
    return false;
  }

  private checkupSeat(t: CheckupTask, step: number, stadium: CheckupStadium) {
    const s = this.s;
    const seat = t.index === 0 ? s.current : other(s.current),
      e = s.players[seat].active!,
      c = e.conditions,
      x = c.exclusive;
    if (step === 1 && c.poison) this.counters(seat, c.poison.counters);
    if (step === 2 && this.checkupBurn(t, seat, e, stadium)) return true;
    if (
      step === 3 &&
      x?.kind === "sleep" &&
      (!t.instance || t.instance === x.id) &&
      this.checkupSleep(t, e, x, stadium)
    )
      return true;
    if (step === 4 && seat === s.current && x?.kind === "paralysis") c.exclusive = null;
    return false;
  }

  private checkupBurn(
    t: CheckupTask,
    seat: SeatId,
    e: InPlayEntityRecord,
    stadium: CheckupStadium,
  ) {
    const s = this.s,
      c = e.conditions,
      rival = other(seat);
    if (!c.burn) return false;
    if (!t.flips.length) {
      this.counters(seat, c.burn.counters);
      t.flips.push(this.checkupFlip("burn", 1, 0));
      t.instance = c.burn.id;
      if (s.config.rules.granular) {
        this.pause(t);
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
      s.events.push({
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

  private checkupSleep(t: CheckupTask, e: InPlayEntityRecord, x: Sleep, stadium: CheckupStadium) {
    const s = this.s,
      c = e.conditions;
    t.instance = x.id;
    const double = stadium?.forest || has(s, e, "double_sleep"),
      count = Math.max(x.coinsRequired, double ? 2 : 1);
    while (t.flips.length < count) {
      t.flips.push(this.checkupFlip("sleep", count, t.flips.length));
      if (s.config.rules.granular && t.flips.length < count) {
        this.pause(t);
        return true;
      }
    }
    const required = Math.max(x.headsRequired, double ? 2 : 1),
      awake = t.flips.filter(Boolean).length >= required;
    s.events.push({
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

  private checkupFlip(purpose: "burn" | "sleep", count: number, index: number) {
    const s = this.s;
    if (!index) this.beginCoins({ kind: "coins", count });
    const group = s.progress.coins.at(-1)!,
      cursor = s.random.cursor,
      raw = this.rawFlip(purpose);
    group.rounds[0]!.flips.push({ cursor, raw, adopted: raw });
    return raw;
  }

  private checkupAbilityCounters() {
    const s = this.s;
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
          !protectsFromAbility(s, host.e, source.seat)
        )
          this.countersOn(host.seat, host.e, 1);
      }
    }
  }

  private sleepFollowups(unawakened: InPlayEntityId[]) {
    const s = this.s;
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
        s.events.push({ ...fact, effect: "heal" });
        e.damageCounters = 0;
      }
      if (nightmare) {
        s.events.push({ ...fact, effect: "nightmare" });
        this.counters(other(seat), 6);
      }
    }
  }
}
