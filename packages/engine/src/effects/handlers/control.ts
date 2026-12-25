import { queryEffectiveBenchLimit } from "../../modifiers/index.js";
import { other } from "../../domain/content.js";
import { matchesBoardCondition } from "../../domain/expr.js";
import {
  additionalDiscardChoices,
  fieldCards,
  opponentEnergyIndices,
  returnEligible,
} from "../../choices/filters.js";
import { availableChoiceBranches } from "../../choices/branch-availability.js";
import { board } from "../../state/queries.js";
import { has } from "../../modifiers/rules.js";
import {
  defineHandler,
  type NodeOf,
  type EffectExecContext,
  type EffectPromptContext,
} from "./types.js";
import { indices, owner } from "./shared.js";
import type { Mutation } from "../mutate.js";

export function branch(m: Mutation) {
  const f = m.s.stack.at(-1)!,
    n = f.nodes[f.stepIndex];
  if (n?.kind !== "random_branch") throw Error("missing random branch");
  const heads = m.s.progress.coins.at(-1)!.rounds.at(-1)!.flips[0]!.adopted;
  m.pushFrame(heads ? n.heads : n.tails, f.sourceCards, "parent", f.iterationTarget);
}
function executeSequence({ child }: EffectExecContext, n: NodeOf<"sequence" | "batch">) {
  child(n.nodes, n.iterationTarget, n.remainingIterationTargets);
}
function hasNoFieldTarget({ s, seat, frame }: EffectPromptContext, n: NodeOf<"optional">) {
  if (n.nodes.length !== 1) return false;
  const first = n.nodes[0];
  switch (first?.kind) {
    case "discard_opponent_energy":
      return !opponentEnergyIndices(s, seat, first).length;
    case "remove_field_card":
      return !fieldCards(s, first, seat).length;
    case "return_pokemon":
      return !board(s.players[seat]).some((host) =>
        returnEligible(s, host, first, frame.sourceCards[0]),
      );
    default:
      return false;
  }
}
function optionalReason(n: NodeOf<"optional">) {
  return n.nodes.some((x) => x.kind === "bench_opponent_hand_basics")
    ? { reason: "optional_inspect_bench" }
    : n.nodes.some((x) => x.kind === "attach_deck_energy")
      ? { reason: "optional_energy" }
      : n.nodes.some(
            (x) =>
              x.kind === "remove_field_card" &&
              x.targets.length === 1 &&
              x.targets[0] === "stadium",
          )
        ? { reason: "optional_stadium_discard" }
        : n.nodes.some((x) => x.kind === "search_deck")
          ? { reason: "optional_search" }
          : n.nodes.some((x) => x.kind === "shuffle_source")
            ? { reason: "optional_shuffle_source" }
            : {};
}
function executeOptional(
  { m, prompt, answer: d, result, child }: EffectExecContext,
  n: NodeOf<"optional" | "choose_one">,
) {
  if (!prompt && (n.kind === "optional" || n.onlyAvailable)) {
    m.complete(result(0));
    return;
  }
  if (d?.kind !== "choose_option") throw Error("option required");
  if (n.kind === "optional" && d.option && n.usageGroup) m.acceptNamedTrigger(n.usageGroup);
  child(n.kind === "optional" ? (d.option ? n.nodes : []) : n.branches[d.option]!);
}

export const controlHandlers = [
  defineHandler("sequence", { execute: executeSequence }),
  defineHandler("batch", { execute: executeSequence }),
  defineHandler("conditional", {
    execute({ s, seat, child }, n) {
      const p = s.players[seat];
      const matched =
        typeof n.condition === "string"
          ? { has_hand: p.hand, has_deck: p.deck, has_bench: p.bench }[n.condition].length > 0
          : matchesBoardCondition(s, seat, n.condition);
      child(matched ? n.then : (n.otherwise ?? []));
    },
  }),
  defineHandler("dependent", {
    execute({ frame: f, child }, n) {
      child(
        f.locals[n.step]?.executed ? n.nodes : [],
        n.useSelectedTarget ? f.locals[n.step]?.selectedTargets?.[0] : f.iterationTarget,
      );
    },
  }),
  defineHandler("repeat", {
    execute({ child }, n) {
      child(Array.from({ length: n.count }, () => ({ kind: "sequence", nodes: n.nodes })));
    },
  }),
  defineHandler("for_each", {
    execute({ s, seat, child }, n) {
      child(
        board(s.players[owner(seat, n.side)]).map((e) => ({
          kind: "sequence",
          nodes: n.nodes,
          iterationTarget: e.id,
        })),
      );
    },
  }),
  defineHandler("random_branch", {
    execute({ m }) {
      m.beginCoins({ kind: "coins", count: 1 });
      if (!m.coins()) return "yield";
      branch(m);
    },
  }),
  defineHandler("optional", {
    prompt(ctx, n) {
      const { s, seat, base } = ctx;
      const p = s.players[seat];
      if (hasNoFieldTarget(ctx, n)) return null;
      if (
        n.nodes[0]?.kind === "bench_opponent_hand_basics" &&
        (!s.players[other(seat)].hand.length ||
          s.players[other(seat)].bench.length >= queryEffectiveBenchLimit(s, other(seat)))
      )
        return null;
      if (n.usageGroup) {
        if (p.namedAbilityUsed.includes(n.usageGroup)) return null;
        const first = n.nodes[0];
        if (
          first?.kind === "draw_cards" &&
          (!p.deck.length ||
            (typeof first.count === "object" &&
              "untilHand" in first.count &&
              p.hand.length >= first.count.untilHand))
        )
          return null;
        if (first?.kind === "discard_hand" && !p.hand.length && !p.deck.length) return null;
        return {
          ...base,
          kind: "choose_option",
          options: [0, 1],
          reason: "optional_named_ability",
        };
      }
      return {
        ...base,
        kind: "choose_option",
        options: [0, 1],
        ...optionalReason(n),
      };
    },
    execute: executeOptional,
  }),
  defineHandler("choose_one", {
    prompt({ s, seat, frame, base }, n) {
      const options = availableChoiceBranches(s, seat, n, frame.sourceCards[0]);
      if (!options.length) return null;
      return {
        ...base,
        kind: "choose_option",
        ...(n.branches[0]?.[0]?.kind === "recover_discard" &&
        n.branches[1]?.[0]?.kind === "recover_discard" &&
        n.branches[0][0].destination === "hand" &&
        n.branches[1][0].destination === "deck"
          ? { reason: "recover_hand_or_deck" }
          : {}),
        options,
      };
    },
    execute: executeOptional,
  }),
  defineHandler("choose_order", {
    prompt({ base }, n) {
      return {
        ...base,
        kind: "choose_order",
        max: n.branches.length,
        options: indices(n.branches.length),
      };
    },
    execute({ answer: d, child }, n) {
      if (d?.kind !== "choose_order") throw Error("order required");
      child(d.order.map((i) => ({ kind: "sequence", nodes: n.branches[i]! })));
    },
  }),
  defineHandler("pause", {
    execute({ m, s, result }) {
      m.complete(result(1));
      if (s.config.rules.granular) {
        m.pause({ kind: "effect" });
        return "yield";
      }
    },
  }),
  defineHandler("coins", {
    execute({ m, result }, n) {
      m.beginCoins(n);
      if (!m.coins()) return "yield";
      m.complete(result(1));
    },
  }),
  defineHandler("end_requirement", {
    execute({ m, s, seat, result }, n) {
      const p = s.players[seat];
      m.requireEnd(!!s.progress.borrowed || !has(s, p.active, n.match));
      m.complete(result(1));
    },
  }),
  defineHandler("dispose_in_use", {
    execute({ m, result }, n) {
      m.complete(result(m.dispose(n.destination ?? "discard")));
    },
  }),
  defineHandler("additional_discard", {
    prompt({ s, frame: f, seat, base }, n) {
      const p = s.players[seat];
      const options = additionalDiscardChoices(s, seat, n, p.hand.length, f.sourceCards[0]);
      return options.includes(1)
        ? { ...base, kind: "choose_option", reason: "additional_discard_cost", options }
        : null;
    },
    execute({ m, answer: d }, n) {
      m.expandStep(
        d?.kind === "choose_option" && d.option === 1
          ? [{ kind: "pay_discard_cost", count: n.count }, ...n.paid]
          : n.unpaid,
      );
    },
  }),
] as const;
