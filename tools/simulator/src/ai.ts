import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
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
import type { MatchContentBundle, CardDefinition } from "@open-poke-dojo/engine";

// Only look up public traits for a print visible in this seat's current projection.
function tactic(card: CardDefinition) {
  if (card.category !== "trainer") return;
  const [first, second] = card.effect;
  if (
    first?.kind === "move_hand" &&
    first.destination === "discard" &&
    first.count === "all" &&
    second?.kind === "draw_cards"
  )
    return "refresh";
  if (first?.kind === "switch_active" && first.side === "self") return "switch";
  if (
    first?.kind === "pay_discard_cost" &&
    second?.kind === "search_deck" &&
    second.filter === "pokemon"
  )
    return "search";
}
export function policyFacts(content: MatchContentBundle) {
  return (id: number) => {
    const print = content.prints[id];
    if (!print) return;
    const card = content.definitions[print.gameplayId];
    if (!card) return;
    const mon = card.category === "pokemon" ? card : card.asPokemon;
    const moves = mon?.attacks ?? card.grantedAttacks ?? [];
    const preferred = moves.reduce<(typeof moves)[number] | undefined>(
      (best, move) => (!best || move.damage > best.damage ? move : best),
      undefined,
    );
    return {
      name: card.name,
      basic: mon?.basic,
      evolvesFrom: mon?.evolvesFrom,
      attackCost: preferred?.cost,
      preferredAttack: preferred?.id,
      energyTransfers: mon?.abilities.flatMap((a) => {
        const step = a.activation?.effect[0];
        return step?.kind === "behavior" &&
          DEFAULT_RULE_SCRIPTS.get(step.id)?.tactic === "transfer_energy"
          ? [
              {
                slot: a.id,
                attribute:
                  typeof step.params?.attribute === "number" ? step.params.attribute : undefined,
              },
            ]
          : [];
      }),
      selfKnockouts: mon?.abilities
        .filter((a) =>
          a.activation?.effect.some(
            (n) =>
              n.kind === "behavior" && DEFAULT_RULE_SCRIPTS.get(n.id)?.tactic === "self_knockout",
          ),
        )
        .map((a) => a.id),
      attribute:
        mon?.attribute ?? (card.category === "energy" ? (card.provides?.[0] ?? 11) : undefined),
      units: card.energyProfile?.units.length,
      trainer: tactic(card),
    };
  };
}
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
          ? Math.max(0, p.options.indexOf("decline"))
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
      if (card.evolvesFrom && inPlay.includes(card.evolvesFrom)) return 3;
      return card.basic ? 2 : 1;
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
          p.reason === "discard_top_count" ||
          (tactical && (p.reason === "counter_count" || p.reason === "optional_energy"))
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
