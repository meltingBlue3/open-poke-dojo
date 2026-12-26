import { boardOps, combatOps, flowOps } from "../operations.js";
import { attacks } from "../../modifiers/index.js";
import { other } from "../../domain/content.js";
import { definition, energyUnits } from "../../state/queries.js";
import { field, Unresolved } from "../../modifiers/rules.js";
import { defineHandler, type NodeOf, type EffectExecContext } from "./types.js";
import { indices, owner, completeHandler } from "./shared.js";

function executeTrainerHandLock(
  { tx, result }: EffectExecContext,
  n: NodeOf<"trainer_hand_lock" | "hand_play_lock">,
) {
  flowOps.lock(tx, n.kind === "hand_play_lock" ? "hand" : "trainer_hand");
  flowOps.complete(tx, result(1));
}

export const locksModifiersHandlers = Object.freeze([
  completeHandler("modifier", ({ tx }, n) => flowOps.modify(tx, n)),
  completeHandler("condition", ({ tx, seat }, n) =>
    combatOps.condition(tx, owner(seat, n.side), n.spec),
  ),
  completeHandler("clear_conditions", ({ s, seat }) =>
    boardOps.clearConditions(s.players[seat].active!),
  ),
  completeHandler("clear_poison", ({ tx }) => combatOps.clearPoison(tx)),
  completeHandler("force_tails", ({ tx }) => flowOps.lock(tx, "tails")),
  completeHandler("trainer_lock", ({ tx }) => flowOps.lock(tx, "trainer")),
  defineHandler("trainer_hand_lock", { execute: executeTrainerHandLock }),
  defineHandler("hand_play_lock", { execute: executeTrainerHandLock }),
  defineHandler("delayed_knockout", {
    execute({ tx, result }) {
      const denied = flowOps.modify(tx, {
        kind: "modifier",
        side: "opponent",
        modifier: {
          kind: "delayed_knockout",
          scope: "entity",
          duration: "until_end_of_opponent_next_turn",
          value: 1,
        },
      });
      flowOps.complete(tx, denied ? result(0, denied) : result(1));
    },
  }),
  defineHandler("gx_survival", {
    execute({ tx, s, seat, result }) {
      const p = s.players[seat];
      if (energyUnits(s, p.active!).length >= 4) flowOps.lock(tx, "survival");
      flowOps.complete(tx, result(1));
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
    execute({ tx, s, seat, answer: d, result }) {
      if (d?.kind !== "choose_option") {
        flowOps.complete(tx, result(0));
        return;
      }
      const active = s.players[other(seat)].active!;
      const move = attacks(s, active)[d.option]!;
      const denied = flowOps.modify(tx, {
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
      flowOps.complete(
        tx,
        result(denied ? 0 : 1, {
          blocked: !!denied,
          selectedTargets: [active.id],
        }),
      );
    },
  }),
  completeHandler("extra_turn", ({ tx }) => flowOps.queueExtra(tx)),
  defineHandler("designate", {
    execute({ tx }) {
      flowOps.request(tx, { kind: "designation" });
      return "yield";
    },
  }),
  defineHandler("rps", {
    execute({ tx, s, seat, result }, n) {
      if (s.window === "M" && !s.progress.borrowed && field(s, other(seat), "rps_block")) {
        flowOps.complete(tx, result(0));
        return;
      }
      flowOps.request(tx, { kind: "rps", reward: n.reward, round: 1 });
      return "yield";
    },
  }),
  defineHandler("borrow", {
    execute({ tx, s, seat, result }, n) {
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
        flowOps.complete(tx, result(0));
        return;
      }
      flowOps.request(tx, { kind: "borrow", from: n.from, cards });
      return "yield";
    },
  }),
] as const);
