import type {
  CardPredicate,
  EnergyAttributeCode,
  RuleTag,
  StaticModifierSpec,
  ValueCondition,
  ValueExpr,
} from "@open-poke-dojo/engine";

type JsonRecord = Record<string, unknown>;

const trait = (value: RuleTag): CardPredicate => ({ kind: "hasTrait", value });
const traits = (tags: RuleTag[]): CardPredicate => ({ kind: "any", predicates: tags.map(trait) });
const vPredicate = (): CardPredicate => traits(["V", "VSTAR", "VMAX", "V-UNION"]);
const constant = (value: number): ValueExpr => ({ kind: "const", value });
const per = (factor: number, expr: ValueExpr): ValueExpr => ({ kind: "mul", factor, expr });
const when = (cond: ValueCondition, value: number): ValueExpr => ({
  kind: "if",
  cond,
  then: constant(value),
});

export type LegacyDamageBonus =
  | { kind: "self_energy" | "own_board_energy"; attribute: EnergyAttributeCode; per: number }
  | { kind: "opponent_taken_prizes"; per: number }
  | { kind: "opponent_trait"; trait: RuleTag; damage: number }
  | { kind: "own_stadium"; damage: number }
  | { kind: "own_attached_named"; name: string; per: number }
  | {
      kind:
        | "self_counters"
        | "both_benches"
        | "opponent_bench"
        | "opponent_energy"
        | "both_active_energy";
      per: number;
    }
  | { kind: "opponent_hand_trainers"; per: number }
  | { kind: "extra_energy"; units: number; damage: number };

/** Convert a legacy AttackSlotDefinition.damageBonus into an additive ValueExpr delta. */
export function normalizeLegacyDamageBonus(bonus: LegacyDamageBonus): ValueExpr {
  switch (bonus.kind) {
    case "own_attached_named":
      return per(bonus.per, {
        kind: "attached_energy_cards",
        scope: "own_board",
        name: bonus.name,
      });
    case "own_board_energy":
    case "self_energy":
      return per(bonus.per, {
        kind: "attached_energy_units",
        scope: bonus.kind === "self_energy" ? "self" : "own_board",
        attribute: bonus.attribute,
      });
    case "opponent_energy":
      return per(bonus.per, { kind: "attached_energy_units", scope: "opponent_active" });
    case "both_active_energy":
      return per(bonus.per, { kind: "attached_energy_units", scope: "both_active" });
    case "opponent_taken_prizes":
      return per(bonus.per, { kind: "taken_prizes", scope: "opponent" });
    case "opponent_trait":
      return when(
        { kind: "opponent_active_matches", predicate: { kind: "hasTrait", value: bonus.trait } },
        bonus.damage,
      );
    case "own_stadium":
      return when({ kind: "own_stadium" }, bonus.damage);
    case "self_counters":
      return per(bonus.per, { kind: "damage_counters", scope: "self" });
    case "opponent_bench":
    case "both_benches":
      return per(bonus.per, {
        kind: "bench_count",
        scope: bonus.kind === "opponent_bench" ? "opponent" : "both",
      });
    case "opponent_hand_trainers":
      return per(bonus.per, {
        kind: "hand_cards",
        scope: "opponent",
        predicate: { kind: "category", value: "trainer" },
      });
    case "extra_energy":
      return when(
        { kind: "gte", expr: { kind: "surplus_energy" }, min: bonus.units },
        bonus.damage,
      );
  }
}

function collectAbilityCombatModifiers(a: JsonRecord, added: StaticModifierSpec[]) {
  if (a.damageAura && typeof a.damageAura === "object") {
    const aura = a.damageAura as { attribute: EnergyAttributeCode; amount: number };
    added.push({
      kind: "damage_out",
      amount: aura.amount,
      scope: "own_board",
      attacker: { kind: "attribute", value: aura.attribute },
      opponentActiveOnly: true,
    });
    delete a.damageAura;
  }
  if (a.damageReduction && typeof a.damageReduction === "object") {
    const r = a.damageReduction as
      | { selfOnly: true; amount: number }
      | { trait: RuleTag; amount: number; nonStacking?: boolean };
    added.push(
      "selfOnly" in r
        ? { kind: "damage_in", delta: -r.amount, scope: "self", opponentAttackOnly: false }
        : {
            kind: "damage_in",
            delta: -r.amount,
            scope: "own_board",
            defender: trait(r.trait),
            opponentAttackOnly: true,
            ...(r.nonStacking === undefined ? {} : { nonStacking: r.nonStacking }),
          },
    );
    delete a.damageReduction;
  }
  if (typeof a.removeWeaknessForAttribute === "number") {
    added.push({
      kind: "remove_weakness",
      scope: "both_boards",
      target: { kind: "attribute", value: a.removeWeaknessForAttribute as EnergyAttributeCode },
      blockedByAbilityProtection: true,
    });
    delete a.removeWeaknessForAttribute;
  }
  if (a.weaknessOverride && typeof a.weaknessOverride === "object") {
    const w = a.weaknessOverride as {
      targetAttribute: EnergyAttributeCode;
      attribute: EnergyAttributeCode;
      factor: number;
    };
    added.push({
      kind: "override_weakness",
      scope: "opponent_board",
      target: { kind: "attribute", value: w.targetAttribute },
      attribute: w.attribute,
      factor: w.factor,
      blockedByAbilityProtection: true,
    });
    delete a.weaknessOverride;
  }
}

function collectAbilityCostModifiers(a: JsonRecord, added: StaticModifierSpec[]) {
  if (a.rule === "free_basic_retreat") {
    added.push({
      kind: "retreat_free",
      scope: "own_board",
      target: { kind: "basic", value: true },
    });
    delete a.rule;
  }
  if (a.waiveAttackCost && typeof a.waiveAttackCost === "object") {
    const w = a.waiveAttackCost as { minLostZone: number };
    added.push({ kind: "waive_attack_cost", scope: "self", minLostZone: w.minLostZone });
    delete a.waiveAttackCost;
  }
  if (typeof a.reduceColorlessByOpponentPrizes === "string") {
    added.push({
      kind: "reduce_colorless_cost",
      scope: "self",
      attackId: a.reduceColorlessByOpponentPrizes,
      by: "opponent_taken_prizes",
      nonStacking: true,
    });
    delete a.reduceColorlessByOpponentPrizes;
  }
  if (a.reduceColorlessByOpponentV === true) {
    added.push({
      kind: "reduce_colorless_cost",
      scope: "self",
      by: "opponent_board_matching",
      match: vPredicate(),
      nonStacking: true,
    });
  }
  delete a.reduceColorlessByOpponentV;
  if (a.mechanic === "expand_tools") {
    added.push({ kind: "tool_limit", scope: "self", limit: 4 });
    delete a.mechanic;
  }
}

function normalizeAbility(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const a: JsonRecord = { ...(raw as JsonRecord) };
  const added: StaticModifierSpec[] = [];
  collectAbilityCombatModifiers(a, added);
  collectAbilityCostModifiers(a, added);
  if (added.length) {
    const existing = Array.isArray(a.staticModifiers) ? a.staticModifiers : [];
    a.staticModifiers = [...added, ...existing];
  }
  return a;
}

function normalizeAttack(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const move: JsonRecord = { ...(raw as JsonRecord) };
  if (move.damageBonus && typeof move.damageBonus === "object") {
    if (move.damageExpr === undefined) {
      move.damageExpr = normalizeLegacyDamageBonus(move.damageBonus as LegacyDamageBonus);
    }
    delete move.damageBonus;
  }
  return move;
}

function normalizeDefinition(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const d: JsonRecord = { ...(raw as JsonRecord) };
  const added: StaticModifierSpec[] = [];
  if (typeof d.retreatReduction === "number") {
    added.push({ kind: "retreat_delta", scope: "self", delta: -d.retreatReduction });
    delete d.retreatReduction;
  }
  if (typeof d.damageToActiveV === "number") {
    added.push({
      kind: "damage_out",
      scope: "self",
      amount: d.damageToActiveV,
      defender: vPredicate(),
      opponentActiveOnly: true,
    });
    delete d.damageToActiveV;
  }
  if (d.damageToActiveTraits && typeof d.damageToActiveTraits === "object") {
    const t = d.damageToActiveTraits as { traits: RuleTag[]; amount: number };
    added.push({
      kind: "damage_out",
      scope: "self",
      amount: t.amount,
      defender: traits(t.traits),
      opponentActiveOnly: true,
    });
    delete d.damageToActiveTraits;
  }
  if (d.stadiumRule === "shrink") {
    added.push({ kind: "bench_limit", scope: "both_boards", limit: 4 });
    delete d.stadiumRule;
  } else if (d.stadiumRule === "expand") {
    added.push({
      kind: "bench_limit",
      scope: "both_boards",
      limit: 8,
      requiresOwnBoardMatch: trait("tera"),
    });
    delete d.stadiumRule;
  }
  if (added.length) {
    const existing = Array.isArray(d.staticModifiers) ? d.staticModifiers : [];
    d.staticModifiers = [...added, ...existing];
  }
  if (Array.isArray(d.attacks)) d.attacks = d.attacks.map(normalizeAttack);
  if (Array.isArray(d.grantedAttacks)) d.grantedAttacks = d.grantedAttacks.map(normalizeAttack);
  if (Array.isArray(d.abilities)) d.abilities = d.abilities.map(normalizeAbility);
  if (d.grant) d.grant = normalizeAbility(d.grant);
  if (d.asPokemon) d.asPokemon = normalizeDefinition(d.asPokemon);
  return d;
}

/** Normalize a frozen schemaVersion 2 package body into strict schemaVersion 3 shape at load time. */
export function normalizePackageV2ToV3(raw: JsonRecord): JsonRecord {
  const revisions = Array.isArray(raw.revisions)
    ? raw.revisions.map((entry) =>
        entry && typeof entry === "object" && !Array.isArray(entry)
          ? {
              ...(entry as JsonRecord),
              definition: normalizeDefinition((entry as JsonRecord).definition),
            }
          : entry,
      )
    : raw.revisions;
  return { ...raw, schemaVersion: 3, revisions };
}
