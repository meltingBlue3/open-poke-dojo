import { expect } from "vitest";
import type { cleanSinglePrint, FrozenRawRecord } from "@open-poke-dojo/card-import";
import type { CardDefinition } from "@open-poke-dojo/engine";
import type { Authoring } from "../src/membership-schema.js";

type Cleaned = ReturnType<typeof cleanSinglePrint>;
type Face = Authoring["prints"][number];
type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
type Attack = Pokemon["attacks"][number];
type SourceSlot = Cleaned["rawSlots"][number];

function checkScaling(attack: Attack, coefficient: number) {
  expect(coefficient).toBeGreaterThan(0);
  if (attack.preDamageCount) {
    expect(attack.preDamageCount.per).toBe(coefficient);
  } else if (attack.coinDamageUntilTails) {
    expect(attack.coinDamageUntilTails.per).toBe(coefficient);
  } else if (attack.damageExpr?.kind === "mul") {
    expect(attack.damageExpr.factor).toBe(coefficient);
  } else if (attack.damageBonus?.kind === "own_attached_named") {
    expect(attack.damageBonus).toMatchObject({ name: "汇流能量", per: coefficient });
  } else {
    expect(attack.damageBonus).toMatchObject({ kind: "opponent_taken_prizes", per: coefficient });
  }
}

function checkPlusDamage(text: string, attack: Attack) {
  const coefficient = Number(text.match(/追加造成(?:.*?×)?(\d+)(?:点)?伤害/u)?.[1]);
  expect(coefficient).toBeGreaterThan(0);
  if (attack.damageExpr?.kind === "if") {
    expect([attack.damageExpr.then, attack.damageExpr.else]).toContainEqual({
      kind: "const",
      value: coefficient,
    });
  } else {
    checkScaling(attack, coefficient);
  }
}

function checkSentinelDamage(text: string, attack: Attack) {
  const multiplier = text.match(/数量×(\d+)点伤害/u);
  const spread = text.match(/所有宝可梦，各造成(\d+)点伤害/u);
  if (multiplier) {
    expect(attack.damage).toBe(0);
    checkScaling(attack, Number(multiplier[1]));
    expect(attack.damageTarget).toBe("any_opponent");
  } else if (spread) {
    // The "none" scalar is not a zero: the source text supplies actual attack damage.
    const amount = Number(spread[1]);
    expect(attack).toMatchObject({ damage: amount, benchDamage: amount, benchDamageAll: true });
  } else {
    expect(attack.damage).toBe(0);
  }
}

function checkDamage(slot: SourceSlot, attack: Attack) {
  const evidence = slot.damage!;
  const text = slot.rawText ?? "";
  switch (evidence.kind) {
    case "times":
      expect(attack.damage).toBe(0);
      checkScaling(attack, evidence.baseValue!);
      break;
    case "sentinel":
      checkSentinelDamage(text, attack);
      break;
    default:
      expect(attack.damage).toBe(evidence.baseValue ?? 0);
      if (evidence.kind === "plus") checkPlusDamage(text, attack);
  }
}

function checkPrintedSlots(face: Face, definition: Pokemon, cleaned: Cleaned) {
  const attacks = cleaned.rawSlots.filter((s) => s.kind === "D" || s.kind === "E");
  const abilities = cleaned.rawSlots.filter((s) => s.kind === "F");
  expect(definition.attacks.map((a) => a.name)).toEqual(attacks.map((a) => a.rawName));
  expect(definition.abilities.map((a) => a.name)).toEqual(abilities.map((a) => a.rawName));
  const sourceTexts: Record<string, string> = {};
  for (const [i, slot] of attacks.entries()) {
    const attack = definition.attacks[i]!;
    expect(slot.cost?.parseComplete).toBe(true);
    expect(attack.cost).toEqual(slot.cost?.knownCodes);
    expect(attack.id.startsWith(slot.kind)).toBe(true);
    checkDamage(slot, attack);
    if (slot.rawText && slot.rawText !== "none") sourceTexts[attack.id] = slot.rawText;
  }
  for (const [i, slot] of abilities.entries()) {
    const ability = definition.abilities[i]!;
    expect(ability.id.startsWith(slot.kind)).toBe(true);
    expect(slot.rawText).not.toBeNull();
    sourceTexts[ability.id] = slot.rawText!;
  }
  // Omission of a "none" text entry is intentional; it is a database sentinel,
  // not an actual printed rules sentence.
  expect(face.slotText ?? {}).toEqual(sourceTexts);
}

export function checkPrintedPokemon(
  face: Face,
  definition: Pokemon,
  source: FrozenRawRecord,
  cleaned: Cleaned,
) {
  const f = cleaned.baseFacts;
  const stages = {
    基础: "basic",
    "1阶进化": "stage1",
    "2阶进化": "stage2",
    V进化: "vmax",
  } as const;
  expect(Object.keys(stages)).toContain(f.evolveText);
  const stage = stages[f.evolveText as keyof typeof stages];
  expect(definition).toMatchObject({
    hp: f.hp,
    attribute: f.attributeCode,
    retreat: f.retreatCost,
    basic: stage === "basic",
    stage,
    weakness: f.weaknessType
      ? { attribute: Number(f.weaknessType), factor: Number(f.weaknessFormula?.replace("×", "")) }
      : null,
    resistance: f.resistanceType
      ? { attribute: Number(f.resistanceType), amount: Math.abs(Number(f.resistanceFormula)) }
      : null,
  });
  expect(definition.ruleTags?.includes("fusion_strike") ?? false).toBe(
    source.parsedDetail?.["specialCard"] === "3",
  );
  const printedRule = source.parsedDetail?.["ruleText"];
  if (printedRule) expect(face.text).toBe(printedRule);
  const ruleTypes = { "1": "V", "1|2": "VMAX", "11": "ex" } as const;
  const ruleType = ruleTypes[source.parsedDetail?.["pokemonType"] as keyof typeof ruleTypes];
  if (ruleType) {
    expect(definition.ruleTags).toContain(ruleType);
    expect(definition.prizes).toBe(ruleType === "VMAX" ? 3 : 2);
  }
  checkPrintedSlots(face, definition, cleaned);
}

export function checkPrintedNonPokemon(
  face: Face,
  definition: Exclude<CardDefinition, Pokemon>,
  cleaned: Cleaned,
) {
  expect(cleaned.rawSlots).toHaveLength(1);
  const slot = cleaned.rawSlots[0]!;
  if (definition.category === "trainer") {
    expect(slot.kind).toBe("T");
    expect(definition.subtype).toBe(cleaned.trainer?.adoptedSubtype);
    // Shared usage boilerplate is represented by the subtype, not duplicated into proprietary text.
    expect(face.text).toBe(cleaned.trainer?.proprietaryText);
  } else {
    expect(slot.kind).toBe("N");
    expect(definition.basic).toBe(false);
    expect(face.text).toBe(slot.rawText);
  }
}
