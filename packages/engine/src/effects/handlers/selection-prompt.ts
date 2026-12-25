import type { CardDefinition } from "../../domain/content.js";
import { matchesCardPredicate } from "../../domain/predicate.js";
import { queryEffectiveBenchLimit } from "../../modifiers/index.js";
import { canBenchBasic, hasRuleBox, isBasic, other } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import type { MatchState, PlayerPrompt } from "../../state/model.js";
import { recoverMatch, discardBenchMatch, matchesFilter } from "../../choices/filters.js";
import { definition, handRefs, top } from "../../state/queries.js";
import type { NodeOf, EffectPromptContext } from "./types.js";
import { cardPrompt } from "./shared.js";

type SelectionNode = NodeOf<
  | "pay_discard_cost"
  | "pay_lost_zone_cost"
  | "look_top"
  | "select_cards"
  | "recover_discard"
  | "bench_from_discard"
  | "search_deck"
>;

function selectionPool({ s, seat, generation }: EffectPromptContext, n: SelectionNode) {
  const p = s.players[seat];
  const zone =
    n.kind === "select_cards"
      ? n.zone
      : (
          {
            search_deck: "deck",
            look_top: "deck",
            pay_discard_cost: "hand",
            pay_lost_zone_cost: "hand",
            recover_discard: "discard",
            bench_from_discard: "discard",
          } as const
        )[n.kind];
  const targetSeat = n.kind === "bench_from_discard" && n.side === "opponent" ? other(seat) : seat;
  const player = s.players[targetSeat];
  const pool =
    n.kind === "look_top"
      ? p.deck.slice(0, n.count)
      : zone === "bench"
        ? p.bench.map(top)
        : player[zone];
  const refs =
    zone === "hand"
      ? handRefs(s, seat)
      : pool.map((_, i) => [zone, seat, generation, p.deckEpoch, i].join("-"));
  return { zone, targetSeat, pool, refs };
}
function selectionGroups(s: MatchState, n: SelectionNode, pool: CardInstanceId[]) {
  const filter = n.kind === "search_deck" ? n.filter : undefined;
  const buckets = n.kind === "search_deck" ? n.buckets : undefined;
  const limits = n.kind === "recover_discard" ? n.buckets : undefined;
  const grouped = buckets ?? limits?.map((b) => b.filter);
  const distinct = filter === "distinct_pokemon_types";
  const groups = distinct
    ? pool.map((id) => {
        const card = definition(s, id);
        return card.category === "pokemon" ? "pokemon_type_" + card.attribute : undefined;
      })
    : grouped &&
      pool.map((id) =>
        grouped.find((b) => matchesFilter(definition(s, id), b, s.config.rules.toolsAreItems)),
      );
  return { groups, limits, distinct };
}
function matchesBenchBasic(
  card: CardDefinition,
  n: Extract<NodeOf<"search_deck">, { filter: "bench_basic" }>,
) {
  return (
    card.category === "pokemon" &&
    canBenchBasic(card) &&
    (!n.noRuleBox || !hasRuleBox(card)) &&
    (n.maxHp === undefined || card.hp <= n.maxHp)
  );
}
function matchesSearch(s: MatchState, id: CardInstanceId, n: NodeOf<"search_deck">) {
  const card = definition(s, id);
  if (n.predicate && !matchesCardPredicate(card, n.predicate)) return false;
  if (!n.filter) return true;
  if (n.filter === "bench_named")
    return card.category === "pokemon" && card.stage !== "vunion" && card.name === n.name;
  if (n.filter === "basic_pokemon_or_energy")
    return card.category === "pokemon"
      ? isBasic(card) && card.attribute === n.attribute
      : card.category === "energy" && card.basic && !!card.provides?.includes(n.attribute);
  if (
    n.filter === "pokemon" &&
    n.maxHp !== undefined &&
    (card.category !== "pokemon" || card.hp > n.maxHp)
  )
    return false;
  if (n.filter === "bench_basic") return matchesBenchBasic(card, n);
  return (
    (!n.namePrefix || card.name.startsWith(n.namePrefix)) &&
    matchesFilter(card, n.filter, s.config.rules.toolsAreItems)
  );
}
function eligible(
  { s, frame: f }: EffectPromptContext,
  n: SelectionNode,
  id: CardInstanceId,
  groups: (string | undefined)[] | undefined,
  i: number,
) {
  if (n.kind === "look_top") {
    const card = definition(s, id);
    return (
      (!n.filter || matchesFilter(card, n.filter, s.config.rules.toolsAreItems)) &&
      (!n.predicate || matchesCardPredicate(card, n.predicate))
    );
  }
  if (n.kind === "pay_discard_cost" || n.kind === "pay_lost_zone_cost")
    return (
      !f.sourceCards.includes(id) &&
      (!n.filter || matchesFilter(definition(s, id), n.filter, s.config.rules.toolsAreItems)) &&
      (!n.predicate || matchesCardPredicate(definition(s, id), n.predicate))
    );
  if (n.kind === "bench_from_discard") {
    return discardBenchMatch(definition(s, id), n);
  }
  if (n.kind === "recover_discard")
    return recoverMatch(
      s,
      id,
      n,
      f.sourceCards[0],
      s.stack.flatMap((frame) => frame.locals.flatMap((x) => x.paidCards ?? [])),
    );
  if (groups)
    return groups[i] !== undefined && (n.kind !== "search_deck" || matchesSearch(s, id, n));

  return n.kind !== "search_deck" || matchesSearch(s, id, n);
}
function selectionData(ctx: EffectPromptContext, n: SelectionNode) {
  const data = selectionPool(ctx, n);
  const groups = selectionGroups(ctx.s, n, data.pool);
  const options = data.refs.filter((_, i) => eligible(ctx, n, data.pool[i]!, groups.groups, i));
  return { ...data, ...groups, options };
}
type SelectionData = ReturnType<typeof selectionData>;
function searchBounds(
  { s, seat }: EffectPromptContext,
  n: NodeOf<"search_deck">,
  { pool, refs, groups, distinct, options }: SelectionData,
) {
  const p = s.players[seat];
  const eligibleGroups = groups
    ? new Set(groups.filter((g, i) => g && options.includes(refs[i]!)))
    : undefined;
  let max = n.buckets
    ? eligibleGroups!.size
    : Math.min(
        n.secondPlayersFirstTurnMax && s.first !== seat && p.personalTurns === 1
          ? n.secondPlayersFirstTurnMax
          : n.max,
        pool.length,
      );
  if (distinct) max = Math.min(max, eligibleGroups!.size);
  max = Math.min(max, options.length);
  if (n.filter === "bench_basic" || n.filter === "bench_named")
    max = Math.min(
      max,
      options.length,
      Math.max(0, queryEffectiveBenchLimit(s, seat) - p.bench.length),
    );
  const min =
    n.allowZero || n.filter || n.buckets || n.predicate ? 0 : n.upTo ? Math.min(1, max) : max;
  return { min, max };
}
function selectionBounds(ctx: EffectPromptContext, n: SelectionNode, data: SelectionData) {
  const { s } = ctx,
    { pool, options, targetSeat, groups, refs } = data;
  const player = s.players[targetSeat];
  let min: number, max: number;
  switch (n.kind) {
    case "look_top":
      if (!pool.length) return null;
      max = Math.min(n.pickCount ?? 1, options.length);
      min = n.filter || n.predicate || n.discardAndDraw ? 0 : max;
      break;
    case "pay_discard_cost":
    case "pay_lost_zone_cost":
      min = max = n.count;
      break;
    case "select_cards":
      min = Math.min(n.min, pool.length);
      max = Math.min(n.max, pool.length);
      break;
    case "bench_from_discard":
      min = 1;
      max = Math.min(
        n.max,
        options.length,
        queryEffectiveBenchLimit(s, targetSeat) - player.bench.length,
      );
      if (max < 1) return null;
      if (n.exact) min = max;
      break;
    case "recover_discard":
      min = 1;
      max = n.buckets
        ? n.buckets.reduce(
            (total, b) =>
              total +
              Math.min(
                b.max,
                groups!.filter((g, i) => g === b.filter && options.includes(refs[i]!)).length,
              ),
            0,
          )
        : Math.min(n.max, options.length);
      if (n.exact) min = max;
      break;
    case "search_deck":
      return searchBounds(ctx, n, data);
  }
  return { min, max };
}
function describeSelection(n: SelectionNode) {
  if (n.kind === "search_deck" && n.destination === "deck_top") return "search_deck_top";
  if (n.kind === "look_top" && n.discardAndDraw) return "look_choose_discard_draw";
  const filter = n.kind === "search_deck" ? n.filter : undefined,
    buckets = n.kind === "search_deck" ? n.buckets : undefined;
  return n.kind === "pay_lost_zone_cost"
    ? "lost_cost"
    : n.kind === "pay_discard_cost" && n.filter
      ? n.filter === "item"
        ? "item_cost"
        : n.filter === "fire_energy"
          ? "fire_energy_cost"
          : "energy_cost"
      : n.kind === "look_top"
        ? n.filter
          ? "look_" + n.filter
          : n.remainderDestination === "lost_zone"
            ? "look_lost"
            : n.remainderDestination === "discard"
              ? "look_discard"
              : "look_top"
        : (filter ?? (buckets ? "one_per_category" : "any"));
}
export function selectionPrompt(ctx: EffectPromptContext, n: SelectionNode): PlayerPrompt | null {
  const { s, seat, base } = ctx;
  const data = selectionData(ctx, n);
  const { options, targetSeat, zone, pool, refs, groups, limits } = data;
  if ((n.kind === "select_cards" || n.kind === "recover_discard") && !options.length) return null;
  const bounds = selectionBounds(ctx, n, data);
  if (!bounds) return null;
  const { min, max } = bounds;
  return cardPrompt(base, zone, describeSelection(n), options, bounds, {
    ...(targetSeat !== seat ? { targetSeat } : {}),
    ...(min === max ? { exact: min } : {}),
    allowZero: min === 0,
    uniqueEntities: true,
    ...(zone === "deck" || n.kind === "recover_discard" || n.kind === "bench_from_discard"
      ? {
          candidates: pool.map((id, i) => ({
            searchRef: refs[i]!,
            print: s.instances[id]!.printId,
            ...(groups?.[i] ? { bucket: groups[i] } : {}),
            ...(groups?.[i] && limits
              ? { bucketLimit: limits.find((b) => b.filter === groups[i])!.max }
              : {}),
          })),
        }
      : {}),
  });
}
