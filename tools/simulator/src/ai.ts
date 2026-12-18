import {
  allowed,
  type Action,
  type AdvanceInput,
  type Decision,
  type PlayerPrompt,
  type SeatId,
  type readMatch,
} from "@open-poke-dojo/engine";
import { CARD_CATALOG, standardPlayableContent } from "@open-poke-dojo/cards";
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
    case "select_cards":
      return { kind, cards: strings.slice(0, p.max) };
    case "select_target":
      return { kind, target: strings[0]! };
    case "allocate_counters": {
      const i = Math.floor(random() * options.length);
      return { kind, allocations: options.map((_, j) => (i === j ? p.total! : 0)) };
    }
    case "choose_option":
      return { kind, option: nums[0]! };
    case "choose_order":
      return { kind, order: nums };
    case "rps":
      return { kind, sign: (["rock", "paper", "scissors"] as const)[Math.floor(random() * 3)]! };
  }
}
export function chooseObserverInput(
  view: ObserverView,
  role: SeatId,
  difficulty: Difficulty,
  rng: Random,
): AdvanceInput["payload"] {
  const player = view.players[role],
    tactical = difficulty === "tactical";
  if (view.role !== "player" || !player.hand) throw Error("player projection required");
  if (view.prompt) {
    const prompt = view.prompt;
    // Score only references published to the chooser. Search candidates are private to that seat.
    if (tactical && prompt.kind === "select_cards" && prompt.candidates) {
      const inPlay = [player.active, ...player.bench].flatMap((e) =>
        e?.print ? [CARD_CATALOG[e.print]?.name] : [],
      );
      const priority = (ref: string | number) => {
        const id = prompt.candidates?.find((c) => c.searchRef === ref)?.print;
        const print = id && standardPlayableContent.prints[id];
        const card = print && standardPlayableContent.definitions[print.gameplayId];
        if (!card || card.category !== "pokemon") return 0;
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
    if (!allowed(view.prompt, decision) || view.prompt.seat !== role)
      throw Error("invalid decision");
    return { type: "decision", decision };
  }
  if (!view.actions.length) throw Error("no action");
  const canAttack = view.actions.some((a) => a.kind === "attack");
  const print = (ref: string) => player.hand!.find((c) => c.ref === ref)?.print;
  function score(a: Action) {
    switch (a.kind) {
      case "play":
      case "assemble":
        return 100;
      case "evolve":
        return 95;
      case "ability":
        return 90;
      case "tool":
      case "role":
        return 85;
      case "stadium":
        return 80;
      case "attach":
      case "attach_batch":
      case "embrace": {
        const target = a.target === 0 ? player.active : player.bench[a.target - 1];
        const move = target?.print && CARD_CATALOG[target.print]?.attacksSummary[0];
        const units =
          target?.attachments?.reduce((sum, id, i) => {
            if (target.roles?.[i] === "basic_energy") return sum + 1;
            if (target.roles?.[i] !== "special_energy") return sum;
            const print = standardPlayableContent.prints[id];
            return (
              sum +
              ((print &&
                standardPlayableContent.definitions[print.gameplayId]?.energyProfile?.units
                  .length) ||
                1)
            );
          }, 0) ?? 0;
        const needed = move ? move.cost.length - units : 0;
        if (a.kind === "embrace" && needed <= 0) return -1;
        const color = a.kind === "attach" ? CARD_CATALOG[print(a.card) ?? 0]?.attribute : undefined;
        return (
          (needed > 0 ? 70 : 40) +
          (a.target === 0 ? 4 : 0) +
          (move && color && move.cost.includes(color) ? 2 : 0)
        );
      }
      case "trainer": {
        const id = print(a.cards[0]!);
        if (id === 9001) return player.deck > 9 && player.hand!.length < 5 ? 60 : -1;
        if (id === 9002)
          return !canAttack && player.bench.some((e) => e.attachments?.length) ? 25 : -1;
        if (id === 881 && player.bench.length >= 3) return -1;
        return 65;
      }
      case "attack":
        return 50;
      case "retreat":
        return !canAttack && player.bench[a.bench]?.attachments?.length ? 20 : -1;
      case "pass":
        return 0;
      case "discard_self":
        return -1;
    }
  }
  const actions = view.actions.map((action) => ({
    action,
    value: (tactical ? score(action) : 0) + rng(),
  }));
  return { type: "action", action: actions.sort((a, b) => b.value - a.value)[0]!.action };
}
