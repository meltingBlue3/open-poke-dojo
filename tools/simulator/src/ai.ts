import type { policyFacts } from "./ai-facts.js";
export { policyFacts } from "./ai-facts.js";
import { scoreAction } from "./ai-score.js";
import {
  allowed,
  fitsCardSelection,
  type Action,
  type AdvanceInput,
  type Decision,
  type PlayerPrompt,
  type SeatId,
  type readMatch,
} from "@open-poke-dojo/engine";
export type ObserverView = Extract<ReturnType<typeof readMatch>, { actions: Action[] }>;
export type Difficulty = "beginner" | "tactical";
type Random = () => number;
function answer(p: PlayerPrompt, random: Random, tactical: boolean): Decision {
  const options = [...p.options];
  if (!tactical)
    for (let i = options.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [options[i], options[j]] = [options[j]!, options[i]!];
    }
  const strings = options.map(String),
    nums = options.map(Number),
    kind = p.kind;
  switch (kind) {
    case "order":
      return { kind, choice: random() < 0.5 ? "first" : "second" };
    case "bonus":
      return { kind, count: tactical ? p.max : Math.floor(random() * (p.max + 1)) };
    case "placement":
    case "supplement": {
      const active = kind === "placement" ? (strings.shift() ?? "") : "";
      const bench = strings
        .filter((s) => !p.benchOptions || p.benchOptions.includes(s))
        .slice(0, p.max);
      return kind === "placement" ? { kind, active, bench } : { kind, bench };
    }
    case "resolve":
      return {
        kind,
        index: tactical
          ? Math.max(
              0,
              p.options.findIndex((x) => x !== "decline"),
            )
          : Math.floor(random() * options.length),
      };
    case "overflow":
      return { kind, indices: nums.slice(0, p.exact) };
    case "prize":
      return { kind, slots: nums.slice(0, p.exact) };
    case "promote":
      return { kind, bench: nums[0]! };
    default:
      return effectAnswer(p, strings, nums, options, random, tactical);
  }
}

function selectCards(p: PlayerPrompt, strings: string[]): Decision {
  const kind = "select_cards";
  if (p.energyAllocation) {
    const cards: string[] = [];
    for (const ref of strings) if (fitsCardSelection(p, [...cards, ref], true)) cards.push(ref);
    return { kind, cards };
  }
  if (p.requiredCardGroup) {
    const required = new Set(p.requiredCardGroup.options);
    const cards = strings.filter((ref) => required.has(ref)).slice(0, p.requiredCardGroup.min);
    return {
      kind,
      cards: [...cards, ...strings.filter((ref) => !cards.includes(ref))].slice(0, p.max),
    };
  }
  if (p.requiredUnits) {
    const units = (ref: string) => p.candidates!.find((c) => c.searchRef === ref)!.units!;
    return { kind, cards: strings.sort((a, b) => units(b) - units(a)).slice(0, p.min) };
  }
  if (!p.allowZero && !p.candidates?.some((c) => c.bucket))
    return { kind, cards: strings.slice(0, p.max) };
  const cards: string[] = [];
  for (const ref of strings) {
    if (cards.length === p.max) break;
    if (allowed(p, { kind, cards: [...cards, ref] })) cards.push(ref);
  }
  return { kind, cards };
}
export function chooseObserverInput(
  view: ObserverView,
  role: SeatId,
  difficulty: Difficulty,
  rng: Random,
  facts: ReturnType<typeof policyFacts>,
): AdvanceInput["payload"] {
  const player = view.players[role],
    tactical = difficulty === "tactical";
  if (view.role !== "player" || !player.hand) throw Error("player projection required");
  if (view.prompt) {
    const prompt = view.prompt;
    if (prompt.seat !== role) throw Error("wrong prompt owner");
    if (tactical) {
      const response = sourceDecision(view, prompt, role, rng, facts);
      if (response) return response;
    }
    return choosePrompt(prompt, player, role, tactical, rng, facts);
  }
  if (!view.actions.length) throw Error("no action");
  const actions = view.actions.map((action) => ({
    action,
    value: (tactical ? scoreAction(action, view, role, facts) : 0) + rng(),
  }));
  return { type: "action", action: actions.sort((a, b) => b.value - a.value)[0]!.action };
}

function choosePrompt(
  prompt: PlayerPrompt,
  player: ObserverView["players"][SeatId],
  role: SeatId,
  tactical: boolean,
  rng: Random,
  facts: ReturnType<typeof policyFacts>,
): AdvanceInput["payload"] {
  // Score only references published to the chooser. Search candidates are private to that seat.
  if (tactical && prompt.kind === "select_cards" && prompt.candidates) {
    const inPlay = [player.active, ...player.bench].flatMap((e) =>
      e?.print ? [facts(e.print)?.name] : [],
    );
    const priority = (ref: string | number) => {
      const candidate = prompt.candidates?.find((c) => c.searchRef === ref);
      if (prompt.filterDesc === "move_basic_energy") return candidate?.host ? 1 : 0;
      const id = candidate?.print;
      const card = id && facts(id);
      if (!card) return 0;
      if (prompt.filterDesc === "discard_cost") return card.energy ? 2 : card.basic ? 0 : 1;
      if (card.energy && !player.hand?.some((c) => facts(c.print)?.energy) && !player.attached)
        return 5;
      return searchPriority(card, inPlay, player, facts);
    };
    const ranked = {
      ...prompt,
      options: [...prompt.options].sort((a, b) => priority(b) - priority(a)),
    };
    const decision = answer(ranked, rng, true);
    if (prompt.seat !== role || !allowed(prompt, decision)) throw Error("invalid search");
    return { type: "decision", decision };
  }
  const decision = answer(prompt, rng, tactical);
  if (!allowed(prompt, decision) || prompt.seat !== role) throw Error("invalid decision");
  return { type: "decision", decision };
}

function effectAnswer(
  p: PlayerPrompt,
  strings: string[],
  nums: number[],
  options: PlayerPrompt["options"],
  random: Random,
  tactical: boolean,
): Decision {
  const kind = p.kind;
  switch (kind) {
    case "select_cards": {
      return selectCards(p, strings);
    }
    case "select_target":
      return { kind, target: strings[0]! };
    case "allocate_counters": {
      const i = Math.floor(random() * options.length);
      const allocations = options.map(() => 0);
      let left = p.total!;
      for (let j = 0; j < options.length && left; j++) {
        const count = Math.min(left, p.maxPerTarget ?? left);
        allocations[(i + j) % options.length] = count;
        left -= count;
      }
      return { kind, allocations };
    }
    case "choose_option":
      return {
        kind,
        option:
          p.reason === "discard_top_count" || (tactical && beneficialOptions.has(p.reason ?? ""))
            ? nums.at(-1)!
            : nums[0]!,
      };
    case "choose_order":
      return { kind, order: nums };
    case "rps":
      return { kind, sign: (["rock", "paper", "scissors"] as const)[Math.floor(random() * 3)]! };
    default:
      throw Error("invalid effect prompt");
  }
}

const beneficialOptions = new Set([
  "counter_count",
  "optional_energy",
  "optional_search",
  "optional_named_ability",
  "move_optional",
  "discard_attached_energy",
  "attach_optional",
  "optional_second_ancient",
]);

function sourceDecision(
  view: ObserverView,
  prompt: PlayerPrompt,
  role: SeatId,
  rng: Random,
  facts: ReturnType<typeof policyFacts>,
): AdvanceInput["payload"] | undefined {
  const player = view.players[role];
  const source = view.promptMeta?.sourcePrint;
  const rival = view.players[role === "A" ? "B" : "A"];

  const card = source ? facts(source) : undefined;
  if (card) {
    if (
      prompt.kind === "choose_option" &&
      !prompt.reason &&
      usefulOptional(card, player, rival) &&
      prompt.options.includes(1)
    )
      return { type: "decision", decision: { kind: "choose_option", option: 1 } };
    const bonus = card.discardBonus;
    const hp = rival.active?.hp;
    if (prompt.reason === "discard_attached_energy" && bonus?.preDamageCount && hp) {
      const needed = Math.ceil((hp - bonus.damage) / bonus.preDamageCount.per);
      if (prompt.kind === "choose_option" && needed <= 0 && prompt.options.includes(0))
        return { type: "decision", decision: { kind: "choose_option", option: 0 } };
      if (prompt.kind === "select_cards" && needed === 1 && prompt.min === 1)
        return choosePrompt({ ...prompt, max: 1 }, player, role, true, rng, facts);
    }
  }
}

type Facts = ReturnType<typeof policyFacts>;
type Player = ObserverView["players"][SeatId];
function usefulOptional(card: NonNullable<ReturnType<Facts>>, player: Player, rival: Player) {
  if (card.entry) return true;
  const triggers = card.triggers ?? [];
  if (triggers.includes("allocate_damage_counters")) return true;
  if (triggers.includes("draw_cards")) return player.handCount < 5 && player.deck > 7;
  if (triggers.includes("recover_discard")) return player.discard.length > 0;
  if (card.disrupt || triggers.includes("discard_attached_energy"))
    return (
      (!card.disrupt || rival.bench.length > 0) &&
      rival.active?.roles?.some((r) => r.endsWith("energy"))
    );
  return false;
}
function searchPriority(
  card: NonNullable<ReturnType<Facts>>,
  inPlay: (string | undefined)[],
  player: ObserverView["players"][SeatId],
  facts: Facts,
) {
  if (card.evolvesFrom && inPlay.includes(card.evolvesFrom)) return 4;
  if (
    card.skipFrom &&
    inPlay.includes(card.skipFrom) &&
    player.hand?.some((c) => facts(c.print)?.trainer === "evolution")
  )
    return 4;
  if (
    card.trainer === "evolution" &&
    player.hand?.some((c) => inPlay.includes(facts(c.print)?.skipFrom ?? ""))
  )
    return 4;
  if (card.basic && player.bench.length >= 4) return 0;
  if (card.basic && card.attackCost?.some((x) => x !== 11) && card.attackCost.length <= 3)
    return 2.5;
  return card.basic ? 2 : 1;
}
