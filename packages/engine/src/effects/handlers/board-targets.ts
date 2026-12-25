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
import { owner } from "./shared.js";

function executeShuffleSource(
  { m, s, frame: f, seat, result }: EffectExecContext,
  n: NodeOf<"shuffle_source" | "discard_source">,
) {
  const p = s.players[seat];
  const source = board(p).find((e) => top(e) === f.sourceCards[0]);
  if (source) m.remove(seat, source, n.kind === "shuffle_source" ? "deck" : "discard");
  m.complete(result(Number(!!source)));
}
function promptSelectTarget(
  { s, seat, actor, generation, base }: EffectPromptContext,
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
    (n.kind !== "return_pokemon" || returnEligible(s, host, n.excludeVAndGX)) &&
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
  { m, s, frame: f, seat, answer: d, result }: EffectExecContext,
  n: NodeOf<"select_target" | "return_pokemon" | "switch_active">,
) {
  if (d?.kind !== "select_target") {
    m.complete(result(0, { selectedTargets: [] }));
    return;
  }
  const a = n.kind === "return_pokemon" ? seat : owner(seat, n.side),
    player = s.players[a],
    i = Number(d.target.split("-").at(-1));
  const target = board(player)[n.kind === "switch_active" && n.target === "active" ? 0 : i]!;
  const id = target.id;
  if (n.kind === "return_pokemon") {
    m.remove(seat, target, "hand");
    m.complete(result(1, { selectedTargets: [id] }));
    return;
  }
  if (n.kind === "select_target") {
    m.complete(result(0, { selectedTargets: [id] }));
    return;
  }
  const ok = m.swap(
    a,
    i - 1,
    n.target,
    f.window === "A5"
      ? "attack"
      : definition(s, f.sourceCards[0]!).category === "pokemon"
        ? "ability"
        : "trainer",
    n.healOutgoing,
  );
  m.complete(result(Number(ok), { blocked: !ok, selectedTargets: [id] }));
}

export const boardTargetsHandlers = [
  defineHandler("devolve", {
    execute({ m, s, seat, result }, n) {
      const targets = board(s.players[other(seat)]).filter((e) => e.layers.length > 1);
      for (const e of targets) m.devolve(e, n.destination);
      m.complete(result(targets.length));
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
      return {
        ...base,
        kind: "select_cards",
        zone: "bench",
        filterDesc: "discard_bench",
        min: count,
        max: count,
        exact: count,
        options: refs,
      };
    },
    execute({ m, s, seat, prompt, answer: d, result }, n) {
      if (!prompt) {
        m.complete(result(0));
        return;
      }
      if (d?.kind !== "select_cards") throw Error("bench selection required");
      const target = owner(seat, n.side);
      const hosts = d.cards.map((ref) => s.players[target].bench[prompt.options.indexOf(ref)]!);
      for (const host of hosts) m.remove(target, host);
      m.complete(result(hosts.length, { selectedTargets: hosts.map((h) => h.id) }));
    },
  }),
  defineHandler("remove_field_card", {
    prompt({ s, seat, generation, base }, n) {
      if (!n.targets.includes("pokemon_tool") && !n.max) return null;
      const candidates = fieldCards(s, n).map(({ card, ...location }, i) => ({
        searchRef: ["field", seat, generation, i].join("-"),
        print: s.instances[card]!.printId,
        ...location,
      }));
      return candidates.length
        ? {
            ...base,
            kind: "select_cards",
            zone: "field",
            filterDesc: "field_" + n.destination,
            min: 1,
            ...(n.max ? { max: Math.min(n.max, candidates.length) } : { exact: 1 }),
            candidates,
            options: candidates.map((c) => c.searchRef),
          }
        : null;
    },
    execute({ m, s, prompt, answer: d, result }, n) {
      const available = fieldCards(s, n);
      // Freeze simultaneous targets before removing any attachment.
      const targets =
        d?.kind === "select_cards"
          ? d.cards.map((ref) => available[prompt!.options.indexOf(ref)]!)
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
        m.removeFieldCard(target, n.destination);
        removed++;
      }
      m.complete(result(removed, { blocked: removed < targets.length }));
    },
  }),
  defineHandler("shuffle_source", { execute: executeShuffleSource }),
  defineHandler("discard_source", { execute: executeShuffleSource }),
  defineHandler("return_bench", {
    execute({ m, result }) {
      m.returnBench();
      m.complete(result(1));
    },
  }),
  defineHandler("return_opponent", {
    execute({ m, result }) {
      m.returnOpponent();
      m.complete(result(1));
    },
  }),
  defineHandler("return_source_with_attachments", {
    execute({ m, result }) {
      m.complete(result(m.returnSourceWithAttachments()));
    },
  }),
  defineHandler("return_pokemon", { prompt: promptSelectTarget, execute: executeSelectTarget }),
  defineHandler("switch_active", {
    promptActor(_s, frame, n) {
      return owner(frame.controller, n.chooser ?? "self");
    },
    prompt: promptSelectTarget,
    execute: executeSelectTarget,
  }),
  defineHandler("knock_out_source", {
    execute({ m, frame: f, result }) {
      m.markSourceKnockout(f.sourceCards[0]!);
      m.complete(result(1));
    },
  }),
  defineHandler("knock_out_opponent", {
    execute({ m, result }) {
      m.complete(result(Number(m.markOpponentKnockout())));
    },
  }),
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
    execute({ m, s, seat, answer: d, result }, n) {
      const a = other(seat),
        recipients = n.zone === "board" ? board(s.players[a]) : s.players[a].bench;
      const allocations = d?.kind === "allocate_counters" ? d.allocations : [];
      const count = allocations.reduce(
        (sum, x, i) => sum + m.placeCounters(a, recipients[i]!, x),
        0,
      );
      m.complete(
        result(count, {
          blocked: count < allocations.reduce((a, b) => a + b, 0),
          selectedTargets: recipients.filter((_, i) => allocations[i]).map((e) => e.id),
        }),
      );
    },
  }),
  defineHandler("place_counter", {
    execute({ m, s, frame: f, seat, result }, n) {
      const p = s.players[seat];
      const target =
        n.target === "source"
          ? board(p).find((e) => isSourceHost(e, f.sourceCards[0]))?.id
          : (f.iterationTarget ??
            s.stack.flatMap((frame) => frame.locals).findLast((x) => x.selectedTargets)
              ?.selectedTargets?.[0]);
      const a = board(p).some((e) => e.id === target) ? seat : other(seat);
      const e = board(s.players[a]).find((x) => x.id === target);
      const count = e ? m.placeCounters(a, e, n.count) : 0;
      m.complete(result(count, { blocked: !!e && !count }));
    },
  }),
  defineHandler("select_target", { prompt: promptSelectTarget, execute: executeSelectTarget }),
] as const;
