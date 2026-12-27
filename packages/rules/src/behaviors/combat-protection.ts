import {
  other,
  pokemon,
  protectsFromAbility,
  type CardScript,
  type RuleTag,
} from "@open-poke-dojo/engine";

const exV: ReadonlySet<RuleTag> = new Set(["ex", "V", "VMAX", "VSTAR", "V-UNION"]);

const preventExV: CardScript = {
  id: "std.block-ex-v-damage",
  onQueryDamage({ s, seat, host, defender, user, step }) {
    if (
      step === "D6" &&
      host === defender &&
      seat !== s.current &&
      pokemon(s, user).ruleTags?.some((tag) => exV.has(tag))
    )
      return { prevent: true };
  },
};

function retaliationCondition(kind: "burn" | "poison"): CardScript {
  return {
    id: "std.retaliate-" + kind,
    didTakeAttackDamage({ s, seat, host, target, damage }) {
      return damage > 0 && host === target && target === s.players[seat].active;
    },
    effectExecute({ s, seat, ops, result }) {
      // A6 may run after the source has left play. Bind to the original attacker,
      // and do not apply a Special Condition to a replacement or a Bench Pokémon.
      const rival = other(seat);
      const attacker = s.players[rival].active;
      if (
        !attacker ||
        attacker.id !== s.progress.strike?.user ||
        protectsFromAbility(s, attacker, seat)
      )
        return ops.flow.complete(result(0));
      ops.board.applyCondition(rival, { kind });
      ops.flow.complete(result(1));
    },
  };
}

export const passiveProtectionScripts: readonly CardScript[] = [
  {
    id: "std.pierce-opposing-active",
    onQueryDamagePierce: ({ host, user, bench }) => host === user && !bench,
  },
  {
    id: "std.block-basic-ex",
    onQueryDamage({ s, seat, host, user, defender, step }) {
      if (step !== "D6" || host !== defender || s.current === seat) return;
      const attacker = pokemon(s, user);
      if (attacker.basic && attacker.ruleTags?.includes("ex")) return { prevent: true };
    },
  },
  preventExV,
  retaliationCondition("burn"),
  retaliationCondition("poison"),
];
