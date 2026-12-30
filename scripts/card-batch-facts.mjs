import { standardAttackTemplate } from "./card-batch-standard.mjs";
import { reviewedDetail } from "./card-batch-reviewed.mjs";
import { isDeepStrictEqual as same } from "node:util";
import { classifyAndSegmentTrainer } from "../tools/card-import/dist/trainer.js";
import { csv, sha } from "./card-batch-io.mjs";
export const clean = (x) =>
  String(x ?? "")
    .normalize("NFC")
    .replace(/\s+/gu, "");
const usage =
  /(?:\|)?在自己的回合(?:可以使用任意张物品卡|只可以使用1张支援者卡|只可使用1张支援者卡)。?$/u;
export const rule = (text) => clean(text).replace(usage, "");
export function trainerEvidence(d, text = d.ruleText) {
  const x = classifyAndSegmentTrainer(
    text ?? null,
    d.trainerType ?? null,
    d.trainerTypeText ?? null,
  );
  const parts = [...x.segments];
  // Strip only recognized *trailing* boilerplate; never drop a prism rule or a proprietary clause.
  while (
    parts.length &&
    (parts.at(-1).role === "separator" || parts.at(-1).role.endsWith("_boilerplate"))
  )
    parts.pop();
  return {
    subtype: x.adoptedSubtype,
    conflicts: x.conflicts,
    body: clean(parts.map((s) => s.rawText).join("")),
  };
}
const stageMap = { 基础: "basic", "1阶进化": "stage1", "2阶进化": "stage2" };
const category = { 1: "pokemon", 2: "trainer", 3: "energy" };
function defense(type, formula, resistance) {
  if (type == null && formula == null) return null;
  const match = (resistance ? /^-(\d+)$/ : /^[×x](\d+)$/u).exec(formula);
  if (!match || !validEnergy(type)) return "TODO_MANUAL";
  return { attribute: Number(type), [resistance ? "amount" : "factor"]: Number(match[1]) };
}
export const validEnergy = (n) => /^(?:[1-9]|1[01])$/u.test(String(n));
export const cost = (s) =>
  s === "0"
    ? []
    : typeof s === "string" && s.split(",").every(validEnergy)
      ? s.split(",").map(Number)
      : null;
export function parseRow(r) {
  const { detail: d, review, conflict } = reviewedDetail(r, JSON.parse(r.detail_json) ?? {}),
    l = JSON.parse(r.list_json) ?? {};
  const rec = {
    id: "cn:" + r.id,
    gid: r.yoren_code,
    name: r.name,
    category: category[r.card_type],
    mark: d.regulationMarkText,
    set: r.commodity_code,
    number: d.collectionNumber,
    raw: r,
    ...(review ? { review, reviewedRaw: { ...r, detail_json: JSON.stringify(d) } } : {}),
    d,
    l,
  };
  if (rec.category === "trainer") rec.trainer = trainerEvidence(d);
  rec.attacks = d.abilityItemList ?? [];
  rec.features = d.cardFeatureItemList ?? [];
  rec.facts = {
    hp: d.hp,
    attribute: Number(d.attribute),
    retreat: d.retreatCost,
    stage: stageMap[d.evolveText],
    weakness: defense(d.weaknessType, d.weaknessFormula, false),
    resistance: defense(d.resistanceType, d.resistanceFormula, true),
  };
  rec.valid =
    !conflict &&
    [d, l].every(
      (v, i) =>
        v.id === r.id &&
        v[i === 0 ? "cardName" : "name"] === r.name &&
        v.yorenCode === r.yoren_code &&
        v.cardType === r.card_type &&
        v.commodityCode === r.commodity_code,
    );
  return rec;
}
// Exclude illustration, set, collector number, regulation mark, etc., never effect text.
export function signature(r) {
  const { d } = r;
  return sha([
    r.gid,
    r.name,
    r.category,
    r.category === "pokemon" ? r.facts : null,
    ...["specialCard", "pokemonType", "trainerType", "energyType", "evolveText", "attribute"].map(
      (k) => d[k] ?? null,
    ),
    r.category === "pokemon" ? d.featureFlag === "1" : null,
    d.pokemonCategory === "太晶宝可梦",
    r.trainer ?? clean(d.ruleText),
    r.attacks.map((a) => [
      clean(a.abilityName),
      a.abilityCost,
      a.abilityDamage,
      clean(a.abilityText),
    ]),
    r.features.map((a) => [clean(a.featureName), clean(a.featureDesc)]),
    Array.isArray(d.skills) && d.skills.length ? d.skills : null,
  ]);
}
export function eligible(r, options) {
  return csv(options.regs ?? "G,H,I").includes(r.mark);
}
export function targetedDamage(attack) {
  if (attack.abilityDamage !== "none") return null;
  const text = clean(attack.abilityText);
  const direct =
    /^给对手的1只(备战)?宝可梦[，,]造成([1-9]\d*)点?伤害。(?:\[备战宝可梦不计算弱点、抗性。\])?$/u.exec(
      text,
    );
  if (direct) {
    const zone = direct[1] ? "opponent_bench" : "any_opponent";
    return {
      tag: direct[1] ? "bench_target" : "board_target",
      fields: { damage: Number(direct[2]), targets: { zone } },
    };
  }
  const gust =
    /^选择对手的1只备战宝可梦，将其与战斗宝可梦互换。然后，给新出场的宝可梦造成([1-9]\d*)伤害。$/u.exec(
      text,
    );
  return gust
    ? { tag: "switch_then_hit", fields: { damage: Number(gust[1]), preDamageSwitch: "self" } }
    : null;
}
function matchesTarget(rule, attack) {
  if (attack.damage !== rule.damage) return false;
  if (rule.targets)
    return (
      attack.targets?.zone === rule.targets.zone &&
      (attack.targets.count ?? 1) === 1 &&
      !attack.preDamageSwitch
    );
  return attack.preDamageSwitch === rule.preDamageSwitch && !attack.targets;
}

function trainerMatch(rec, d) {
  if (rec.trainer.conflicts.length || rec.trainer.subtype !== d.subtype) return "trainer_subtype";
  const form = d.asPokemon;
  if (
    !same(
      rec.features.map((a) => a.featureName),
      (form?.abilities ?? []).map((a) => a.name),
    )
  )
    return "abilities";
  if (rec.attacks.length || form?.attacks?.length) return "unverified_trainer_attacks";
  return null;
}

function energyMatch(rec, d) {
  if (!["1", "2"].includes(rec.d.energyType) || d.basic !== (rec.d.energyType === "1"))
    return "energy_subtype";
  if (rec.canonicalId && d.basic && !same(d.provides, [rec.facts.attribute])) return "attribute";
  if (rec.canonicalId && (rec.attacks.length || rec.features.length)) return "energy_slots";
  return null;
}
export function sameDefinition(rec, d) {
  if (!rec.valid || !rec.number || d.category !== rec.category || d.name !== rec.name)
    return "identity_or_category";
  if (d.category === "trainer") return trainerMatch(rec, d);
  if (d.category === "energy") return energyMatch(rec, d);
  const f = rec.facts;
  if (d.basic !== (f.stage === "basic") || !f.stage) return "basic/stage";
  for (const key of Object.keys(f)) if (!same(f[key], d[key] ?? null)) return key;
  const abilities = rec.features.map((a) => a.featureName);
  if (
    !same(
      abilities,
      (d.abilities ?? []).map((a) => a.name),
    )
  )
    return "abilities";
  if (rec.attacks.length !== d.attacks.length) return "attacks.length";
  return rec.canonicalId ? canonicalAttacks(rec, d) : bronzeAttacks(rec, d);
}
function bronzeAttacks(rec, d) {
  for (const [i, a] of rec.attacks.entries()) {
    const attack = d.attacks[i],
      damage = String(a.abilityDamage);
    if (a.abilityName !== attack.name || !same(cost(a.abilityCost), attack.cost))
      return "attacks.name/cost";
    const target = targetedDamage(a);
    if (target) {
      if (!matchesTarget(target.fields, attack)) return "attacks.target_damage";
      continue;
    }
    // Pure multipliers have no printed base. A zero base alone does not prove a reprint:
    // require the exact full-clause template, factor, predicate and execution hooks.
    if (damage.endsWith("×") && attack.damage === 0 && typeof attack.coin !== "object") {
      const expected = standardAttackTemplate(clean(a.abilityText), damage);
      const { id: _id, name: _name, cost: _cost, ...actual } = attack;
      if (!expected || !same(expected.fields, actual)) return "attacks.multiplier";
      continue;
    }
    const plain = damage === "none" ? 0 : /^(\d+)[+×-]?$/u.exec(damage)?.[1];
    // A pure coin multiplication has no base damage in the engine.
    const expected = damage.endsWith("×") && typeof attack.coin === "object" ? 0 : Number(plain);
    if (plain == null || expected !== attack.damage) return "attacks.damage";
  }
  return null;
}
// Silver has already adjudicated gameplay equivalence. A printed multiplier is not
// necessarily the engine's base damage; do not reverse-engineer effects from prose.
function canonicalAttacks(rec, d) {
  for (const [i, a] of rec.attacks.entries()) {
    const slot = d.attacks[i];
    if (
      a.abilityName !== slot.name ||
      (a.abilityCost != null && !same(cost(a.abilityCost), slot.cost))
    )
      return "attacks.name/cost";
    const damage = /^(\d+)[+-]?$/u.exec(a.abilityDamage);
    if (damage && Number(damage[1]) !== slot.damage) return "attacks.damage";
  }
  return null;
}
export function printFor(r, gid, slotText = {}) {
  const p = { gameplayId: gid, printId: r.id, setCode: r.set, collectorNumber: r.number };
  if (Object.keys(slotText).length) p.slotText = slotText;
  const text = r.canonicalId ? r.rawText : r.d.ruleText;
  if (text) p.text = text;
  return p;
}
