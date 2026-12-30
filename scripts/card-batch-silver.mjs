import { comparePrintId, isCardPrintId } from "../packages/cards/dist/print-id.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { csv, databasePath } from "./card-batch-io.mjs";

function checkSchema(db) {
  if (db.prepare("PRAGMA user_version").get().user_version !== 2)
    throw Error("Expected Silver user_version 2");
  const tables = new Set(
    db
      .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
      .all()
      .map((t) => t.name),
  );
  for (const name of [
    "silver_meta",
    "silver_identities",
    "silver_legacy_opd_aliases",
    "silver_locale_variants",
    "silver_prints",
    "silver_mirrors",
  ])
    if (!tables.has(name)) throw Error("Missing Silver table: " + name);
  const version = db.prepare("SELECT value FROM silver_meta WHERE key='schemaVersion'").get();
  if (String(version?.value) !== "2") throw Error("Expected Silver schemaVersion 2");
}

function defense(json, resistance) {
  const side = JSON.parse(json);
  if (side === null) return null;
  const key = resistance ? "amount" : "factor";
  const match = (resistance ? /^-(\d+)$/u : /^×(\d+)$/u).exec(side.formula);
  const value = side[key] ?? (match && Number(match[1]));
  if (!Number.isInteger(value) || !Number.isInteger(side.attribute)) return "TODO_MANUAL";
  return { attribute: side.attribute, [key]: value };
}

function variant(row) {
  if (
    row.is_provisional !== 1 &&
    (row.is_provisional !== 0 || !/^GC-\d{6}$/u.test(row.canonical_id))
  )
    throw Error("Invalid Silver permanent identity: " + row.canonical_id);
  const ruleTags = JSON.parse(row.rule_tags_json);
  // Silver models V evolution as one stage. OPD distinguishes the two printed rules.
  const stage =
    row.stage === "v_evolution" ? ruleTags.find((t) => t === "vstar" || t === "vmax") : row.stage;
  return {
    canonicalId: row.canonical_id,
    legacyId: row.legacy_opd_id,
    provisional: row.is_provisional === 1,
    category: row.category,
    subtype: row.subtype,
    name: row.canonical_name,
    body: row.canonical_body,
    slots: JSON.parse(row.slots_json),
    ruleTags,
    facts: {
      hp: row.hp,
      attribute: row.attribute,
      retreat: row.retreat,
      stage,
      weakness: defense(row.weakness_json, false),
      resistance: defense(row.resistance_json, true),
    },
    prints: [],
  };
}

// A single in-memory index per invocation keeps all lookups on the same read transaction.
function catalog(db, locale) {
  const identities = new Map(),
    legacy = new Map();
  function bind(id, card) {
    if (!card || legacy.has(id)) throw Error("Invalid or ambiguous Silver legacy_opd_id: " + id);
    legacy.set(id, card);
  }
  const query = db.prepare(
    "SELECT i.*, v.canonical_name, v.canonical_body, v.slots_json FROM silver_identities i " +
      "LEFT JOIN silver_locale_variants v ON v.canonical_id=i.canonical_id AND v.locale=?",
  );
  for (const row of query.iterate(locale)) {
    const card = variant(row);
    if (identities.has(card.canonicalId))
      throw Error("Duplicate Silver identity: " + card.canonicalId);
    identities.set(card.canonicalId, card);
    if (card.legacyId) bind(card.legacyId, card);
  }
  for (const row of db
    .prepare("SELECT legacy_opd_id, canonical_id FROM silver_legacy_opd_aliases")
    .iterate())
    bind(row.legacy_opd_id, identities.get(row.canonical_id));
  return { identities, resolve: (id) => identities.get(id) ?? legacy.get(id) };
}

export function readSilver(v) {
  const path = databasePath(v);
  const locale = v.locale ?? "zh-CN";
  const regs = v.regs === undefined ? null : new Set(csv(v.regs));
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA query_only=ON; BEGIN");
    checkSchema(db);
    const index = catalog(db, locale);
    // The representative/mirror partition is owned entirely by Silver.
    const seen = new Set();
    const query = db.prepare("SELECT * FROM silver_prints WHERE locale=? ORDER BY print_uid");
    for (const p of query.iterate(locale)) {
      if (regs && !regs.has(p.regulation_mark)) continue;
      if (
        !isCardPrintId(p.print_uid) ||
        p.print_uid.slice(0, 2) !== { "zh-CN": "cn", en: "en", ja: "ja" }[locale]
      )
        throw Error("Invalid Silver print_uid: " + p.print_uid);
      if (seen.has(p.print_uid)) throw Error("Duplicate Silver print: " + p.print_uid);
      seen.add(p.print_uid);
      if (!/^[a-f0-9]{64}$/iu.test(p.source_row_sha256))
        throw Error("Invalid Silver source_row_sha256: " + p.print_uid);
      const card = index.identities.get(p.canonical_id);
      if (!card?.slots) throw Error("Missing Silver locale variant: " + p.canonical_id);
      card.prints.push({
        id: p.print_uid,
        gid: p.yoren_code,
        set: p.set_code,
        number: p.collector_number,
        mark: p.regulation_mark,
        rawText: p.raw_text,
        rawSlots: JSON.parse(p.raw_slots_json),
        sourceRowSha256: p.source_row_sha256,
      });
    }
    return { ...index, sha256: createHash("sha256").update(readFileSync(path)).digest("hex") };
  } finally {
    db.close();
  }
}

// Adapt the canonical fields to the existing template interface. Never parse raw text for identity.
export function silverRecord(card, print) {
  const { slots, category, subtype, canonicalId, facts, name, body } = card;
  const attacks = [...slots.attacks, ...slots.skills.filter((s) => s.kind === "attack")];
  const abilities = [...slots.abilities, ...slots.skills.filter((s) => s.kind === "ability")];
  return {
    ...print,
    canonicalId,
    category,
    subtype,
    facts,
    name,
    provisional: card.provisional,
    legacyId: card.legacyId,
    ruleTags: card.ruleTags,
    gid: print.gid ?? card.legacyId,
    valid: !!name && !!print.set && isCardPrintId(print.id),
    trainer: category === "trainer" ? { subtype, conflicts: [], body } : undefined,
    d: {
      ruleText: body,
      featureFlag: abilities.length ? "1" : "2",
      trainerTypeText: subtype === "stadium" ? "竞技场" : null,
      energyType: subtype === "basic" ? "1" : subtype === "special" ? "2" : null,
      skills: slots.skills,
    },
    attacks: attacks.map((a) => ({
      abilityName: a.name,
      abilityText: a.text || "none",
      abilityCost: a.costSequence?.length === 0 ? "0" : a.costSequence?.join(","),
      abilityDamage:
        a.baseDamage == null ? "none" : String(a.baseDamage) + (a.damageModifier ?? ""),
    })),
    features: abilities.map((a) => ({ featureName: a.name, featureDesc: a.text })),
  };
}

export function silverRecords(index) {
  return [...index.identities.values()]
    .flatMap((card) => card.prints.map((p) => silverRecord(card, p)))
    .sort((a, b) => comparePrintId(a.id, b.id));
}

export function silverSlotText(r, definition) {
  const { abilityItemList = [], cardFeatureItemList = [], skills = [] } = r.rawSlots;
  const attacks = abilityItemList.map((a) => a.abilityText);
  const abilities = cardFeatureItemList.map((f) => f.featureDesc);
  for (const [i, skill] of r.d.skills.entries())
    (skill.kind === "attack" ? attacks : abilities).push(skills[i]?.desc);
  const form = definition.asPokemon ?? definition;
  const result = {};
  for (const [i, a] of r.attacks.entries()) {
    const text = attacks[i] ?? a.abilityText;
    if (text && text !== "none") result[form.attacks[i].id] = text;
  }
  for (const [i, f] of r.features.entries())
    result[form.abilities[i].id] = abilities[i] ?? f.featureDesc;
  return result;
}
