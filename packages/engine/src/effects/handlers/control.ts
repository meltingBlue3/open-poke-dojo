import { type EngineTx, flowOps } from "../operations.js";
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
import {
  defineHandler,
  type NodeOf,
  type EffectExecContext,
  type EffectPromptContext,
} from "./types.js";
import { indices, owner } from "./shared.js";

export function branch(tx: EngineTx) {
  const f = tx.s.stack.at(-1)!,
    n = f.nodes[f.stepIndex];
  if (n?.kind !== "random_branch") throw Error("missing random branch");
  const heads = tx.s.progress.pendingCoin!.rounds.at(-1)!.flips[0]!.adopted;
  flowOps.pushFrame(tx, heads ? n.heads : n.tails, f.sourceCards, "parent", f.iterationTarget);
}
function executeSequence({ s, seat, child }: EffectExecContext, n: NodeOf<"sequence">) {
  if (n.forEach) {
    child(
      board(s.players[owner(seat, n.forEach)]).map((host) => ({
        kind: "sequence",
        nodes: n.nodes,
        iterationTarget: host.id,
      })),
    );
  } else if (n.repeat) {
    child(Array.from({ length: n.repeat }, () => ({ kind: "sequence", nodes: n.nodes })));
  } else child(n.nodes, n.iterationTarget, n.remainingIterationTargets);
}
function hasNoFieldTarget({ s, seat, frame }: EffectPromptContext, n: NodeOf<"optional">) {
  if (n.nodes.length !== 1) return false;
  const first = n.nodes[0];
  switch (first?.kind) {
    case "discard_attached_energy":
      return first.target === "opponent_active" && !opponentEnergyIndices(s, seat, first).length;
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
function noBenchSpaceToInspect({ s, seat }: EffectPromptContext, n: NodeOf<"optional">) {
  const first = n.nodes[0];
  if (first?.kind !== "inspect_hand" || first.destination !== "bench") return false;
  const opponent = other(seat),
    p = s.players[opponent];
  return !p.hand.length || p.bench.length >= queryEffectiveBenchLimit(s, opponent);
}
function optionalReason(n: NodeOf<"optional">) {
  return n.nodes.some((x) => x.kind === "inspect_hand" && x.destination === "bench")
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
          : n.nodes.some((x) => x.kind === "return_pokemon" && x.destination === "deck")
            ? { reason: "optional_shuffle_source" }
            : {};
}
function executeOptional(
  { tx, prompt, answer: d, result, child }: EffectExecContext,
  n: NodeOf<"optional" | "choose">,
) {
  if (n.kind === "choose" && n.orderAll) {
    if (d?.kind !== "choose_order") throw Error("order required");
    child(d.order.map((i) => ({ kind: "sequence", nodes: n.branches[i]! })));
    return;
  }
  if (!prompt && (n.kind === "optional" || n.onlyAvailable)) {
    flowOps.complete(tx, result(0));
    return;
  }
  if (d?.kind !== "choose_option") throw Error("option required");
  if (n.kind === "optional" && d.option && n.usageGroup)
    flowOps.acceptNamedTrigger(tx, n.usageGroup);
  child(n.kind === "optional" ? (d.option ? n.nodes : []) : n.branches[d.option]!);
}

export const controlHandlers = Object.freeze([
  defineHandler("sequence", { execute: executeSequence }),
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
  defineHandler("random_branch", {
    execute({ tx }) {
      flowOps.beginCoins(tx, { kind: "coins", count: 1 });
      if (!flowOps.coins(tx)) return "yield";
      branch(tx);
    },
  }),
  defineHandler("optional", {
    prompt(ctx, n) {
      const { s, seat, base } = ctx;
      const p = s.players[seat];
      if (hasNoFieldTarget(ctx, n)) return null;
      if (noBenchSpaceToInspect(ctx, n)) return null;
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
        if (
          first?.kind === "move_hand" &&
          first.count === "all" &&
          first.destination === "discard" &&
          !p.hand.length &&
          !p.deck.length
        )
          return null;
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
  defineHandler("choose", {
    prompt({ s, seat, frame, base }, n) {
      if (n.orderAll)
        return {
          ...base,
          kind: "choose_order",
          max: n.branches.length,
          options: indices(n.branches.length),
        };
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
  defineHandler("coins", {
    execute({ tx, result }, n) {
      flowOps.beginCoins(tx, n);
      if (!flowOps.coins(tx)) return "yield";
      flowOps.complete(tx, result(1));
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
    execute({ tx, answer: d }, n) {
      flowOps.expandStep(
        tx,
        d?.kind === "choose_option" && d.option === 1
          ? [{ kind: "pay_discard_cost", count: n.count }, ...n.paid]
          : n.unpaid,
      );
    },
  }),
] as const);
