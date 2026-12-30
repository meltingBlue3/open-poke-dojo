import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import type { Action, SeatId } from "@open-poke-dojo/engine";
import type { ObserverView, policyFacts } from "./ai.js";

function scoreTrainer(
  player: ObserverView["players"][SeatId],
  trainer: string | undefined,
  canAttack: boolean,
) {
  const hand = player.handCount;
  if (trainer === "openingRefresh" && player.personalTurns === 1)
    return player.deck > 6 && hand <= 6 ? 61 : -1;
  if (trainer === "refresh" || trainer === "openingRefresh")
    return player.deck > 9 && hand < 5 ? 60 : -1;
  if (trainer === "draw") return hand < 7 && player.deck > 6 ? 62 : -1;
  if (trainer === "basicSearch") return player.bench.length < 4 && player.deck > 1 ? 78 : -1;
  return scoreResource(player, trainer, canAttack);
}
function scoreResource(player: Player, trainer: string | undefined, canAttack: boolean) {
  const hand = player.handCount;
  if (trainer === "energyRecovery" || trainer === "recovery")
    return player.discard.length && hand < 7 ? 63 : -1;
  if (trainer === "energySearch") return player.deck > 2 && hand < 7 ? 64 : -1;
  if (trainer === "evolution") return 94;
  if (trainer === "accelerate") return player.bench.length ? 73 : -1;
  if (trainer === "gust") return canAttack ? 54 : -1;
  if (trainer === "switch")
    return !canAttack && player.bench.some((e) => e.attachments?.length) ? 25 : -1;
  if (trainer === "search") return player.deck > 2 && hand < 8 ? 65 : -1;
  return 53;
}
type Facts = ReturnType<typeof policyFacts>;
type Player = ObserverView["players"][SeatId];
type Host = Player["active"] | Player["bench"][number] | undefined;

export function scoreAction(a: Action, view: ObserverView, role: SeatId, facts: Facts) {
  const player = view.players[role];
  const available = hasRequiredField(view, player, facts);
  const canAttack = available && view.actions.some((a) => a.kind === "attack");
  const print = (ref: string) => player.hand!.find((c) => c.ref === ref)?.print;
  switch (a.kind) {
    case "play":
    case "assemble":
      return 100;
    case "evolve":
      return 95;
    case "ability": {
      const host = [player.active, ...player.bench][a.target];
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
      return view.stadium?.owner === role ? -1 : 80;
    case "card_action":
      return scoreScriptAction(a, player, facts, print);
    case "attach":
    case "attach_batch": {
      const target = a.target === 0 ? player.active : player.bench[a.target - 1];
      return scoreAttachment(a, target, facts, print);
    }
    case "trainer": {
      return trainerValue(print(a.cards[0]!), player, facts, canAttack);
    }
    default:
      if (a.kind === "attack" && !available) return -1;
      return scoreTurnAction(a, player, canAttack, facts);
  }
}

function scoreScriptAction(
  a: Extract<Action, { kind: "card_action" }>,
  player: Player,
  facts: Facts,
  print: (ref: string) => string | undefined,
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
    (!player.bench.length ||
      opponent.prizes.filter(Boolean).length <= 1 ||
      (host === player.active && canAttack))
  )
    return -1;
  return scoreManual(host, a, player, canAttack, facts);
}
function scoreManual(
  host: Host,
  a: Extract<Action, { kind: "ability" }>,
  player: Player,
  canAttack: boolean,
  facts: Facts,
) {
  const slot = host?.print
    ? facts(host.print)?.abilities?.find((x) => x.slot === a.slot)
    : undefined;
  if (!slot) return -1;
  if (slot.attach) return 83;
  if (slot.unlimited) return -1;
  if (slot.risky) return canAttack || !player.bench.length ? -1 : 14;
  if (slot.draw) return player.handCount < 5 && player.deck > 7 ? 59 : -1;
  if (slot.search) return player.deck > 1 ? 82 : -1;
  return 56;
}

function scoreAttachment(
  a: Extract<Action, { kind: "attach" | "attach_batch" | "card_action" }>,
  target: Host,
  facts: Facts,
  print: (ref: string) => string | undefined,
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
  const color = a.kind === "attach" ? facts(print(a.card) ?? "")?.attribute : undefined;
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
      return retreatScore(player.bench[a.bench], canAttack, facts);
    case "pass":
      return 0;
    case "discard_self":
      return -1;
  }
}

function retreatScore(host: Host, canAttack: boolean, facts: Facts) {
  if (canAttack || !host?.print) return -1;
  if (facts(host.print)?.entry) return 28;
  return host.attachments?.length ? 20 : -1;
}

function hasRequiredField(view: ObserverView, player: Player, facts: Facts) {
  return !!view.stadium || !player.active?.print || !facts(player.active.print)?.needsStadium;
}

function trainerValue(id: string | undefined, player: Player, facts: Facts, canAttack: boolean) {
  const trainer = id ? facts(id)?.trainer : undefined;
  if (trainer === "energyRecovery" && !player.discard.some((x) => facts(x)?.energy)) return -1;
  return scoreTrainer(player, trainer, canAttack);
}
