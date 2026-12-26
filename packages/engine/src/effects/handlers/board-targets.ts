import { boardOps, combatOps, flowOps } from "../operations.js";
import { other } from "../../domain/content.js";
import type { PlayerPrompt } from "../../state/model.js";
import { returnEligible, benchMatches, fieldCards } from "../../choices/filters.js";
import { board, definition, isSourceHost, pokemon, top } from "../../state/queries.js";
import {
  defineHandler,
  type NodeOf,
  type EffectExecContext,
  type EffectPromptContext,
} from "./types.js";
import { cardPrompt, owner, completeHandler } from "./shared.js";

function executeShuffleSource(
  { tx, s, frame: f, seat, result }: EffectExecContext,
  n: NodeOf<"shuffle_source" | "discard_source">,
) {
  const p = s.players[seat];
  const source = board(p).find((e) => top(e) === f.sourceCards[0]);
  if (
    n.kind === "discard_source" &&
    !s.progress.borrowed &&
    s.staging.some((x) => x.purpose === "in_use_trainer" && f.sourceCards.includes(x.card))
  )
    return flowOps.complete(tx, result(flowOps.dispose(tx)));
  if (source)
    boardOps.leavePlay(tx, seat, source, n.kind === "shuffle_source" ? "deck" : "discard");
  flowOps.complete(tx, result(Number(!!source)));
}
function promptSelectTarget(
  { s, seat, actor, generation, base, frame }: EffectPromptContext,
  n: NodeOf<"select_target" | "return_pokemon" | "switch_active">,
): PlayerPrompt | null {
  const side = n.kind === "return_pokemon" ? seat : owner(seat, n.side),
    player = s.players[side];
  if (
    n.kind === "switch_active" &&
    n.basicOnly &&
    (!player.active || !pokemon(s, player.active).basic)
  )
    return null;
  const zone =
    n.kind === "switch_active" ? "bench" : n.kind === "return_pokemon" ? "board" : n.zone;
  const options = board(player).flatMap((host, i) =>
    (zone === "board" || (zone === "active") === (i === 0)) &&
    (n.kind !== "return_pokemon" || returnEligible(s, host, n, frame.sourceCards[0])) &&
    (n.kind !== "switch_active" || benchMatches(s, host, n))
      ? [actor + "-" + generation + "-" + i]
      : [],
  );
  return options.length
    ? {
        ...base,
        kind: "select_target",
        ...(n.kind === "select_target" ? { targetSeat: side } : {}),
        options,
      }
    : null;
}
function executeSelectTarget(
  { tx, s, seat, answer: d, result }: EffectExecContext,
  n: NodeOf<"select_target" | "return_pokemon" | "switch_active">,
) {
  if (d?.kind !== "select_target") {
    flowOps.complete(tx, result(0, { selectedTargets: [] }));
    return;
  }
  const a = n.kind === "return_pokemon" ? seat : owner(seat, n.side),
    player = s.players[a],
    i = Number(d.target.split("-").at(-1));
  const target = board(player)[n.kind === "switch_active" && n.target === "active" ? 0 : i]!;
  const id = target.id;
  if (n.kind === "return_pokemon") {
    const { blocked } = boardOps.removeEntity(tx, seat, target, "hand", n.keepAttachments);
    flowOps.complete(tx, result(blocked ? 0 : 1, { blocked, selectedTargets: [id] }));
    return;
  }
  if (n.kind === "select_target") {
    flowOps.complete(tx, result(0, { selectedTargets: [id] }));
    return;
  }
  const ok = boardOps.swap(tx, a, i - 1, n.target, { healOutgoing: n.healOutgoing ?? 0 });
  flowOps.complete(tx, result(Number(ok), { blocked: !ok, selectedTargets: [id] }));
}

export const boardTargetsHandlers = Object.freeze([
  defineHandler("devolve", {
    execute({ tx, s, seat, result }, n) {
      const targets = board(s.players[other(seat)]).filter((e) => e.layers.length > 1);
      let applied = 0;
      for (const e of targets) if (boardOps.devolve(tx, e, n.destination)) applied++;
      flowOps.complete(tx, result(applied, { blocked: applied < targets.length }));
    },
  }),
  defineHandler("discard_bench_to", {
    promptActor(_s, frame, n) {
      return owner(frame.controller, n.side);
    },
    prompt({ s, actor, generation, base }, n) {
      const bench = s.players[actor].bench;
      const count = bench.length - n.remaining;
      if (count <= 0) return null;
      const refs = bench.map((_, i) => ["bench", actor, generation, i].join("-"));
      return cardPrompt(base, "bench", "discard_bench", refs, count);
    },
    execute({ tx, s, seat, prompt, answer: d, result }, n) {
      if (!prompt) {
        flowOps.complete(tx, result(0));
        return;
      }
      if (d?.kind !== "select_cards") throw Error("bench selection required");
      const target = owner(seat, n.side);
      const hosts = d.cards.map((ref) => s.players[target].bench[prompt.options.indexOf(ref)]!);
      for (const host of hosts) boardOps.leavePlay(tx, target, host);
      flowOps.complete(tx, result(hosts.length, { selectedTargets: hosts.map((h) => h.id) }));
    },
  }),
  defineHandler("remove_field_card", {
    prompt({ s, seat, generation, base }, n) {
      if (n.all || (!n.targets.includes("pokemon_tool") && !n.max)) return null;
      const candidates = fieldCards(s, n, seat).map(({ card, ...location }, i) => ({
        searchRef: ["field", seat, generation, i].join("-"),
        print: s.instances[card]!.printId,
        ...location,
      }));
      return candidates.length
        ? cardPrompt(
            base,
            "field",
            "field_" + n.destination,
            candidates.map((c) => c.searchRef),
            { min: 1, max: n.max ? Math.min(n.max, candidates.length) : base.max },
            { candidates, ...(!n.max ? { exact: 1 } : {}) },
          )
        : null;
    },
    execute({ tx, s, seat, prompt, answer: d, result }, n) {
      const available = fieldCards(s, n, seat);
      // Freeze simultaneous targets before removing any attachment.
      const targets =
        d?.kind === "select_cards"
          ? d.cards.map((ref) => available[prompt!.options.indexOf(ref)]!)
          : n.all
            ? available
            : available.slice(0, 1);
      let removed = 0;
      for (const target of targets) {
        const stadium = target.host === undefined ? definition(s, target.card) : undefined;
        const rootSource = s.stack[0]?.sourceCards[0];
        const root = rootSource ? definition(s, rootSource) : undefined;
        // Heat Factory ◇ can be selected (including as the only target).
        // Only an Item or Supporter actually played from hand is ineffective.
        if (
          stadium &&
          "immuneToHandTrainerEffects" in stadium &&
          stadium.immuneToHandTrainerEffects &&
          root?.category === "trainer" &&
          (root.subtype === "item" || root.subtype === "supporter") &&
          s.staging.some((entry) => entry.card === rootSource && entry.purpose === "in_use_trainer")
        )
          continue;
        boardOps.removeFieldCard(tx, target, n.destination);
        removed++;
      }
      flowOps.complete(tx, result(removed, { blocked: removed < targets.length }));
    },
  }),
  defineHandler("shuffle_source", { execute: executeShuffleSource }),
  defineHandler("discard_source", { execute: executeShuffleSource }),
  completeHandler("return_bench", ({ tx }) => boardOps.returnBench(tx)),
  completeHandler("return_opponent", ({ tx }) => boardOps.returnOpponent(tx)),
  completeHandler("return_source_with_attachments", ({ tx }) =>
    boardOps.returnSourceWithAttachments(tx),
  ),
  defineHandler("return_pokemon", { prompt: promptSelectTarget, execute: executeSelectTarget }),
  defineHandler("switch_active", {
    promptActor(_s, frame, n) {
      return owner(frame.controller, n.chooser ?? "self");
    },
    prompt: promptSelectTarget,
    execute: executeSelectTarget,
  }),
  completeHandler("knock_out_source", ({ tx, frame }) =>
    combatOps.markSourceKnockout(tx, frame.sourceCards[0]!),
  ),
  completeHandler("knock_out_opponent", ({ tx }) =>
    combatOps.markOpponentKnockout(tx) ? 1 : { blocked: true },
  ),
  defineHandler("allocate_damage_counters", {
    prompt({ s, seat, actor, generation, base }, n) {
      const opponent = s.players[other(seat)];
      const options = (n.zone === "board" ? board(opponent) : opponent.bench).map(
        (_, i) => actor + "-" + generation + "-" + (i + Number(n.zone !== "board")),
      );
      if (!options.length) return null;
      const total = Math.min(n.total, options.length * (n.perTarget ?? n.total));
      return {
        ...base,
        kind: "allocate_counters",
        total,
        max: total,
        options,
        ...(n.perTarget ? { maxPerTarget: n.perTarget } : {}),
        ...(n.fixedPerTarget && n.perTarget ? { fixedPerTarget: n.perTarget } : {}),
        ...(n.optional ? { allowZero: true } : {}),
      };
    },
    execute({ tx, s, seat, answer: d, result }, n) {
      const a = other(seat),
        recipients = n.zone === "board" ? board(s.players[a]) : s.players[a].bench;
      const allocations = d?.kind === "allocate_counters" ? d.allocations : [];
      const count = allocations.reduce(
        (sum, x, i) => sum + combatOps.placeCounters(tx, a, recipients[i]!, x),
        0,
      );
      flowOps.complete(
        tx,
        result(count, {
          blocked: count < allocations.reduce((a, b) => a + b, 0),
          selectedTargets: recipients.filter((_, i) => allocations[i]).map((e) => e.id),
        }),
      );
    },
  }),
  defineHandler("place_counter", {
    execute({ tx, s, frame: f, seat, result }, n) {
      const p = s.players[seat];
      const target =
        n.target === "source"
          ? board(p).find((e) => isSourceHost(e, f.sourceCards[0]))?.id
          : (f.iterationTarget ??
            s.stack.flatMap((frame) => frame.locals).findLast((x) => x.selectedTargets)
              ?.selectedTargets?.[0]);
      const a = board(p).some((e) => e.id === target) ? seat : other(seat);
      const e = board(s.players[a]).find((x) => x.id === target);
      const count = e ? combatOps.placeCounters(tx, a, e, n.count) : 0;
      flowOps.complete(tx, result(count, { blocked: !!e && !count }));
    },
  }),
  defineHandler("select_target", { prompt: promptSelectTarget, execute: executeSelectTarget }),
] as const);
