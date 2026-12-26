import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import type { Action, SeatId } from "@open-poke-dojo/engine";
import type { ObserverView, policyFacts } from "./ai.js";

function scoreTrainer(
  player: ObserverView["players"][SeatId],
  trainer: string | undefined,
  canAttack: boolean,
) {
  if (trainer === "refresh") return player.deck > 9 && player.hand!.length < 5 ? 60 : -1;
  if (trainer === "switch")
    return !canAttack && player.bench.some((e) => e.attachments?.length) ? 25 : -1;
  if (trainer === "search" && player.bench.length >= 3) return -1;
  return 65;
}
type Facts = ReturnType<typeof policyFacts>;
type Player = ObserverView["players"][SeatId];
type Host = Player["active"] | Player["bench"][number] | undefined;

export function scoreAction(a: Action, view: ObserverView, role: SeatId, facts: Facts) {
  const player = view.players[role];
  const canAttack = view.actions.some((a) => a.kind === "attack");
  const print = (ref: string) => player.hand!.find((c) => c.ref === ref)?.print;
  switch (a.kind) {
    case "play":
    case "assemble":
      return 100;
    case "evolve":
      return 95;
    case "ability": {
      const host = a.target === 0 ? player.active : player.bench[a.target - 1];
      return scoreAbility(
        a,
        host,
        player,
        view.players[role === "A" ? "B" : "A"],
        canAttack,
        facts,
      );
    }
    case "tool":
    case "role":
      return 85;
    case "use_stadium":
      return 92;
    case "stadium":
      return 80;
    case "card_action":
      return scoreScriptAction(a, player, facts, print);
    case "attach":
    case "attach_batch": {
      const target = a.target === 0 ? player.active : player.bench[a.target - 1];
      return scoreAttachment(a, target, facts, print);
    }
    case "trainer": {
      const id = print(a.cards[0]!);
      return scoreTrainer(player, id ? facts(id)?.trainer : undefined, canAttack);
    }
    default:
      return scoreTurnAction(a, player, canAttack, facts);
  }
}

function scoreScriptAction(
  a: Extract<Action, { kind: "card_action" }>,
  player: Player,
  facts: Facts,
  print: (ref: string) => number | undefined,
) {
  const tactic = DEFAULT_RULE_SCRIPTS.get(a.scriptId)?.tactic;
  if (tactic === "recover_supporter") return player.supporterUsed ? -1 : 62;
  const slot = a.targets?.[0];
  if (tactic !== "attach_energy" || slot === undefined) return 85;
  return scoreAttachment(a, slot === 0 ? player.active : player.bench[slot - 1], facts, print);
}

function scoreAbility(
  a: Extract<Action, { kind: "ability" }>,
  host: Host,
  player: Player,
  opponent: Player,
  canAttack: boolean,
  facts: Facts,
) {
  const transfer =
    host?.print && facts(host.print)?.energyTransfers?.find((t) => t.slot === a.slot);
  if (transfer) {
    // Do not repeatedly move the same energy back and forth. Only move a visible
    // eligible bench Energy to an Active that cannot currently attack.
    return !canAttack &&
      player.bench.some((e) =>
        e.attachments?.some(
          (p, i) => e.roles?.[i] === "basic_energy" && facts(p)?.attribute === transfer.attribute,
        ),
      )
      ? 60
      : -1;
  }
  if (
    host?.print &&
    facts(host.print)?.selfKnockouts?.some((id) => id === a.slot) &&
    (!player.bench.length || opponent.prizes.filter(Boolean).length <= 1)
  )
    return -1;
  return 90;
}

function scoreAttachment(
  a: Extract<Action, { kind: "attach" | "attach_batch" | "card_action" }>,
  target: Host,
  facts: Facts,
  print: (ref: string) => number | undefined,
) {
  const cost = target?.print && facts(target.print)?.attackCost;
  const units =
    target?.attachments?.reduce((sum, id, i) => {
      if (target.roles?.[i] === "basic_energy") return sum + 1;
      if (target.roles?.[i] !== "special_energy") return sum;
      return sum + (facts(id)?.units ?? 1);
    }, 0) ?? 0;
  const needed = cost ? cost.length - units : 0;
  if (a.kind === "card_action" && needed <= 0) return -1;
  const color = a.kind === "attach" ? facts(print(a.card) ?? 0)?.attribute : undefined;
  return (
    (needed > 0 ? 70 : 40) +
    ((a.kind === "card_action" ? a.targets?.[0] : a.target) === 0 ? 4 : 0) +
    (cost && color && cost.includes(color) ? 2 : 0)
  );
}

function scoreTurnAction(
  a: Extract<Action, { kind: "attack" | "retreat" | "pass" | "discard_self" }>,
  player: Player,
  canAttack: boolean,
  facts: Facts,
) {
  switch (a.kind) {
    case "attack":
      return player.active?.print && facts(player.active.print)?.preferredAttack === a.attack
        ? 51
        : 50;
    case "retreat":
      return !canAttack && player.bench[a.bench]?.attachments?.length ? 20 : -1;
    case "pass":
      return 0;
    case "discard_self":
      return -1;
  }
}
