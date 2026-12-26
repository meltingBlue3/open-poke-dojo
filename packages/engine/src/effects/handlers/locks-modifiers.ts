import { attacks } from "../../modifiers/index.js";
import { other } from "../../domain/content.js";
import { definition, energyUnits } from "../../state/queries.js";
import { field, Unresolved } from "../../modifiers/rules.js";
import { defineHandler, type NodeOf, type EffectExecContext } from "./types.js";
import { indices, owner, completeHandler } from "./shared.js";

function executeTrainerHandLock(
  { m, result }: EffectExecContext,
  n: NodeOf<"trainer_hand_lock" | "hand_play_lock">,
) {
  m.lock(n.kind === "hand_play_lock" ? "hand" : "trainer_hand");
  m.complete(result(1));
}

export const locksModifiersHandlers = Object.freeze([
  completeHandler("modifier", ({ m }, n) => m.modify(n)),
  completeHandler("condition", ({ m, seat }, n) => m.condition(owner(seat, n.side), n.spec)),
  completeHandler("clear_conditions", ({ m, s, seat }) =>
    m.clearConditions(s.players[seat].active!),
  ),
  completeHandler("clear_poison", ({ m }) => m.clearPoison()),
  completeHandler("force_tails", ({ m }) => m.lock("tails")),
  completeHandler("trainer_lock", ({ m }) => m.lock("trainer")),
  defineHandler("trainer_hand_lock", { execute: executeTrainerHandLock }),
  defineHandler("hand_play_lock", { execute: executeTrainerHandLock }),
  defineHandler("delayed_knockout", {
    execute({ m, result }) {
      m.modify({
        kind: "modifier",
        side: "opponent",
        modifier: {
          kind: "delayed_knockout",
          scope: "entity",
          duration: "until_end_of_opponent_next_turn",
          value: 1,
        },
      });
      m.complete(result(1));
    },
  }),
  defineHandler("gx_survival", {
    execute({ m, s, seat, result }) {
      const p = s.players[seat];
      if (energyUnits(s, p.active!).length >= 4) m.lock("survival");
      m.complete(result(1));
    },
  }),
  defineHandler("lock_attack", {
    prompt({ s, seat, base }, n) {
      const active = s.players[other(seat)].active;
      const attackNames = active ? attacks(s, active).map((a) => a.name) : [];
      return attackNames.length
        ? {
            ...base,
            kind: "choose_option",
            reason: n.kind,
            attackNames,
            options: indices(attackNames.length),
          }
        : null;
    },
    execute({ m, s, seat, answer: d, result }) {
      if (d?.kind !== "choose_option") {
        m.complete(result(0));
        return;
      }
      const active = s.players[other(seat)].active!;
      const move = attacks(s, active)[d.option]!;
      const before = s.modifiers.length;
      m.modify({
        kind: "modifier",
        side: "opponent",
        modifier: {
          kind: "cannot_attack",
          scope: "entity",
          duration: "until_end_of_opponent_next_turn",
          filter: { attackSlotId: move.id },
          value: 1,
        },
      });
      m.complete(
        result(s.modifiers.length - before, {
          blocked: s.modifiers.length === before,
          selectedTargets: [active.id],
        }),
      );
    },
  }),
  completeHandler("extra_turn", ({ m }) => m.queueExtra()),
  defineHandler("designate", {
    execute({ m }) {
      m.request({ kind: "designation" });
      return "yield";
    },
  }),
  defineHandler("rps", {
    execute({ m, s, seat, result }, n) {
      if (s.window === "M" && !s.progress.borrowed && field(s, other(seat), "rps_block")) {
        m.complete(result(0));
        return;
      }
      m.request({ kind: "rps", reward: n.reward, round: 1 });
      return "yield";
    },
  }),
  defineHandler("borrow", {
    execute({ m, s, seat, result }, n) {
      const p = s.players[seat];
      const rival = s.players[other(seat)];
      const pool =
        n.from === "own_hand" ? p.hand : n.from === "rival_hand" ? rival.hand : rival.discard;
      const cards = pool.filter((id) => {
        const d = definition(s, id);
        return d.category === "trainer" && d.subtype === "supporter";
      });
      if (s.progress.borrowed) throw new Unresolved("nested supporter");
      if (n.from === "rival_hand" && s.window === "M" && field(s, other(seat), "rps_block"))
        throw new Unresolved("protected hand");
      if (!pool.length) {
        m.complete(result(0));
        return;
      }
      m.request({ kind: "borrow", from: n.from, cards });
      return "yield";
    },
  }),
] as const);
