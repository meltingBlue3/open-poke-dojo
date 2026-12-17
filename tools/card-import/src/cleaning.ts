import { extractGrant } from "./grants.js";
import {
  ENERGY_ATTRIBUTE_BY_CODE,
  type EnergyAttributeCode,
  type EnergyAttributeName,
  type PrintedCardCategory,
} from "@open-poke-dojo/engine";
import {
  classifyNumberMissingness,
  classifyStringMissingness,
  isWholeFieldSentinel,
  normalizeLoose,
  normalizeRuleText,
} from "./text.js";
import { classifyAndSegmentTrainer } from "./trainer.js";
import type {
  BaseFacts,
  Finding,
  FrozenRawRecord,
  GrantedPowerClue,
  ParsedCost,
  ParsedDamage,
  RawSlotRecord,
  RuleSignalHit,
  RuleSignalId,
  TrainerClassificationResult,
} from "./types.js";

/** Audited Basic Energy name -> attribute code table (Spec 13 Appendix 2 §5 & 05-energy-cards.md). */
export const BASIC_ENERGY_ATTRIBUTE_BY_NAME: Readonly<Record<string, EnergyAttributeCode>> = {
  基本草能量: 1,
  基本火能量: 2,
  基本水能量: 3,
  基本雷能量: 4,
  基本超能量: 5,
  基本斗能量: 6,
  基本恶能量: 7,
  基本钢能量: 8,
  基本妖能量: 9,
};

const VALID_ENERGY_CODES = new Set<number>([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);

function asCardCategory(code: string | null): PrintedCardCategory | "unknown" {
  if (code === "1") return "pokemon";
  if (code === "2") return "trainer";
  if (code === "3") return "energy";
  return "unknown";
}

function splitTokens(raw: string | null, separator: "|" | ","): string[] {
  if (!raw) return [];
  return raw
    .split(separator)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function parseAttackCost(obj: Record<string, unknown>, key: string): ParsedCost {
  if (!(key in obj)) {
    return {
      raw: null,
      missingness: "missing_key",
      positions: [],
      knownCodes: [],
      unknownTokens: [],
      hasTrailingEmpty: false,
      hasMixedSentinel: false,
      hasCode12: false,
      parseComplete: false,
    };
  }
  const rawVal = obj[key];
  if (rawVal === null || rawVal === undefined) {
    return {
      raw: null,
      missingness: "explicit_null",
      positions: [],
      knownCodes: [],
      unknownTokens: [],
      hasTrailingEmpty: false,
      hasMixedSentinel: false,
      hasCode12: false,
      parseComplete: false,
    };
  }
  if (typeof rawVal !== "string")
    return { ...parseAttackCost({}, key), missingness: "unparseable" };
  const raw = rawVal;
  if (raw.trim().length === 0) {
    return {
      raw,
      missingness: "empty_or_whitespace",
      positions: [],
      knownCodes: [],
      unknownTokens: [],
      hasTrailingEmpty: false,
      hasMixedSentinel: false,
      hasCode12: false,
      parseComplete: false,
    };
  }
  if (isWholeFieldSentinel(raw)) {
    return {
      raw,
      missingness: "sentinel",
      positions: [raw],
      knownCodes: [],
      unknownTokens: [],
      hasTrailingEmpty: false,
      hasMixedSentinel: false,
      hasCode12: false,
      parseComplete: false,
    };
  }

  const positions = raw.split(",");
  const knownCodes: EnergyAttributeCode[] = [];
  const unknownTokens: string[] = [];
  let hasTrailingEmpty = false;
  let hasMixedSentinel = false;
  let hasCode12 = false;

  for (let i = 0; i < positions.length; i += 1) {
    const tok = positions[i]!.trim();
    if (tok === "") {
      if (i === positions.length - 1) hasTrailingEmpty = true;
      unknownTokens.push("");
      continue;
    }
    if (isWholeFieldSentinel(tok)) {
      if (positions.length > 1) hasMixedSentinel = true;
      unknownTokens.push(tok);
      continue;
    }
    if (/^[1-9]\d*$/.test(tok)) {
      const n = Number(tok);
      if (VALID_ENERGY_CODES.has(n)) {
        knownCodes.push(n as EnergyAttributeCode);
      } else {
        if (n === 12) hasCode12 = true;
        unknownTokens.push(tok);
      }
      continue;
    }
    unknownTokens.push(tok);
  }

  const parseComplete =
    unknownTokens.length === 0 && !hasTrailingEmpty && !hasMixedSentinel && !hasCode12;

  return {
    raw,
    missingness: parseComplete ? "present" : "unparseable",
    positions,
    knownCodes,
    unknownTokens,
    hasTrailingEmpty,
    hasMixedSentinel,
    hasCode12,
    parseComplete,
  };
}

export function parseLiteralDamage(obj: Record<string, unknown>, key: string): ParsedDamage {
  if (!(key in obj)) {
    return { raw: null, missingness: "missing_key", kind: "sentinel", baseValue: null };
  }
  const rawVal = obj[key];
  if (rawVal === null || rawVal === undefined) {
    return { raw: null, missingness: "explicit_null", kind: "sentinel", baseValue: null };
  }
  if (typeof rawVal !== "string")
    return { raw: null, missingness: "unparseable", kind: "invalid", baseValue: null };
  const raw = rawVal;
  const trimmed = raw.trim();
  if (trimmed === "" || isWholeFieldSentinel(raw)) {
    return {
      raw,
      missingness: trimmed === "" ? "empty_or_whitespace" : "sentinel",
      kind: "sentinel",
      baseValue: null,
    };
  }
  if (!Number.isSafeInteger(Number(trimmed.replace(/[+×xX*－-]$/u, ""))))
    return { raw, missingness: "unparseable", kind: "invalid", baseValue: null };
  if (/^\d+$/.test(trimmed)) {
    return { raw, missingness: "present", kind: "number", baseValue: Number(trimmed) };
  }
  if (/^\d+\+$/.test(trimmed)) {
    return { raw, missingness: "present", kind: "plus", baseValue: Number(trimmed.slice(0, -1)) };
  }
  if (/^\d+[×xX*]$/.test(trimmed)) {
    return { raw, missingness: "present", kind: "times", baseValue: Number(trimmed.slice(0, -1)) };
  }
  if (/^\d+[-－]$/.test(trimmed)) {
    return { raw, missingness: "present", kind: "minus", baseValue: Number(trimmed.slice(0, -1)) };
  }
  return { raw, missingness: "unparseable", kind: "invalid", baseValue: null };
}

/**
 * Exact R01-R17 Rule Signal detector matching 01-rules.json & 09-rule-coverage.json member sets.
 */
export function detectRuleSignals(
  cardName: string,
  printedCategory: PrintedCardCategory | "unknown",
  detail: Record<string, unknown>,
): RuleSignalHit[] {
  const pokemonTypes = new Set(
    splitTokens(
      printedCategory === "pokemon" && typeof detail["pokemonType"] === "string"
        ? detail["pokemonType"]
        : null,
      "|",
    ),
  );
  const specialCards = new Set(
    splitTokens(typeof detail["specialCard"] === "string" ? detail["specialCard"] : null, ","),
  );
  const evolveText =
    printedCategory === "pokemon" && typeof detail["evolveText"] === "string"
      ? detail["evolveText"].trim()
      : "";
  const pokemonCategory =
    typeof detail["pokemonCategory"] === "string" ? detail["pokemonCategory"].trim() : "";
  const rawRule = typeof detail["ruleText"] === "string" ? detail["ruleText"] : "";
  const normRule =
    printedCategory === "pokemon"
      ? (normalizeRuleText(rawRule).match(
          /^(?:成为M进化宝可梦时,自己的回合结束。)?当(?:宝可梦(?:GX|V|VMAX|VSTAR|ex|EX)|TAGTEAM)昏厥时,对手(?:将|可)拿取\d+张奖赏卡。/u,
        )?.[0] ?? "")
      : "";

  const hits: RuleSignalHit[] = [];
  const add = (id: RuleSignalId, evidence: string[], weakSignal = false): void => {
    hits.push({ id, evidence, weakSignal });
  };

  // R06 TAG TEAM (Pokémon only: specialCard 5 OR TAG TEAM KO rule sentence; must precede R01 separation)
  const isTagTeam =
    printedCategory === "pokemon" &&
    (specialCards.has("5") || normRule.includes("当TAGTEAM昏厥时"));

  // R01 普通宝可梦GX (pokemonType 4 excluding TAG TEAM, or GX KO rule sentence)
  if (
    printedCategory === "pokemon" &&
    !isTagTeam &&
    (pokemonTypes.has("4") || normRule.includes("当宝可梦GX昏厥时"))
  ) {
    const ev: string[] = [];
    if (pokemonTypes.has("4")) ev.push("pokemonType:4");
    if (normRule.includes("当宝可梦GX昏厥时")) ev.push("ruleText:GX_KO");
    add("R01", ev);
  }

  // R02 基础宝可梦V (pokemonType 1 excluding 2/3/8, OR base V KO rule sentence)
  if (
    printedCategory === "pokemon" &&
    ((pokemonTypes.has("1") &&
      !pokemonTypes.has("2") &&
      !pokemonTypes.has("3") &&
      !pokemonTypes.has("8")) ||
      normRule.includes("当宝可梦V昏厥时"))
  ) {
    const ev: string[] = [];
    if (pokemonTypes.has("1")) ev.push("pokemonType:1(base)");
    if (normRule.includes("当宝可梦V昏厥时")) ev.push("ruleText:V_KO");
    add("R02", ev);
  }

  // R03 VMAX
  if (pokemonTypes.has("2") || normRule.includes("当宝可梦VMAX昏厥时")) {
    const ev: string[] = [];
    if (pokemonTypes.has("2")) ev.push("pokemonType:2");
    if (normRule.includes("当宝可梦VMAX昏厥时")) ev.push("ruleText:VMAX_KO");
    add("R03", ev);
  }

  // R04 VSTAR
  if (pokemonTypes.has("3") || normRule.includes("当宝可梦VSTAR昏厥时")) {
    const ev: string[] = [];
    if (pokemonTypes.has("3")) ev.push("pokemonType:3");
    if (normRule.includes("当宝可梦VSTAR昏厥时")) ev.push("ruleText:VSTAR_KO");
    add("R04", ev);
  }

  // R05 V-UNION
  if (pokemonTypes.has("8") || evolveText === "V-UNION") {
    const ev: string[] = [];
    if (pokemonTypes.has("8")) ev.push("pokemonType:8");
    if (evolveText === "V-UNION") ev.push("evolveText:V-UNION");
    add("R05", ev);
  }

  // R06 TAG TEAM
  if (isTagTeam) {
    const ev: string[] = [];
    if (specialCards.has("5")) ev.push("specialCard:5");
    if (normRule.includes("当TAGTEAM昏厥时")) ev.push("ruleText:TAGTEAM_KO");
    add("R06", ev);
  }

  // R07 宝可梦ex (new lowercase ex) + legacy uppercase EX (strict case preservation, P07!)
  if (printedCategory === "pokemon") {
    const isNewEx =
      pokemonTypes.has("11") ||
      specialCards.has("6") ||
      cardName.endsWith("ex") ||
      normRule.includes("当宝可梦ex昏厥时");
    const isOldEx = cardName.endsWith("EX") || normRule.includes("当宝可梦EX昏厥时");
    if (isNewEx || isOldEx) {
      const ev: string[] = [];
      if (pokemonTypes.has("11")) ev.push("pokemonType:11");
      if (specialCards.has("6")) ev.push("specialCard:6");
      if (cardName.endsWith("ex")) ev.push("name:ex");
      if (cardName.endsWith("EX")) ev.push("name:EX(legacy)");
      if (normRule.includes("当宝可梦ex昏厥时")) ev.push("ruleText:ex_KO");
      if (normRule.includes("当宝可梦EX昏厥时")) ev.push("ruleText:EX_KO(legacy)");
      add("R07", ev);
    }
  }

  // R08 光辉宝可梦
  if (pokemonTypes.has("7") || (printedCategory === "pokemon" && cardName.startsWith("光辉"))) {
    const ev: string[] = [];
    if (pokemonTypes.has("7")) ev.push("pokemonType:7");
    if (cardName.startsWith("光辉")) ev.push("name:光辉");
    add("R08", ev);
  }

  // R09 ◇ 棱镜之星 (cross-category: Pokémon, Trainer, Energy)
  if (specialCards.has("4") || cardName.endsWith("◇")) {
    const ev: string[] = [];
    if (specialCards.has("4")) ev.push("specialCard:4");
    if (cardName.endsWith("◇")) ev.push("name:◇");
    add("R09", ev);
  }

  // R10 太晶 (weak signal only: pokemonCategory === '太晶宝可梦')
  if (printedCategory === "pokemon" && pokemonCategory === "太晶宝可梦") {
    add("R10", ["pokemonCategory:太晶宝可梦"], true);
  }

  // R11 古代
  if (specialCards.has("7")) {
    add("R11", ["specialCard:7"]);
  }

  // R12 未来
  if (specialCards.has("8")) {
    add("R12", ["specialCard:8"]);
  }

  // R13 ACE SPEC
  if (specialCards.has("9")) {
    add("R13", ["specialCard:9"]);
  }

  // R14 M进化
  if (evolveText === "M进化") {
    add("R14", ["evolveText:M进化"]);
  }

  // R15 BREAK
  if (evolveText === "BREAK进化") {
    add("R15", ["evolveText:BREAK进化"]);
  }

  // R16 LEGEND
  if (evolveText === "传说") {
    add("R16", ["evolveText:传说"]);
  }

  // R17 LV.X
  if (evolveText === "LV.X") {
    add("R17", ["evolveText:LV.X"]);
  }

  return hits;
}

export interface CleanedPrintIntermediate {
  readonly printId: number;
  readonly rawName: string;
  readonly looseName: string;
  readonly baseFacts: BaseFacts;
  readonly rawSlots: readonly RawSlotRecord[];
  readonly trainer?: TrainerClassificationResult;
  readonly grantedPowers: readonly GrantedPowerClue[];
  readonly ruleSignals: readonly RuleSignalHit[];
  readonly findings: readonly Finding[];
}

/**
 * Stages 3 & 4: Align every print and all its original slots in order,
 * parse numeric/cost/damage/energy/trainer/rule fields, and emit granular findings without losing raw facts.
 */
export function cleanSinglePrint(rec: FrozenRawRecord): CleanedPrintIntermediate {
  const printId = rec.printId;
  const rawName = typeof rec.row.name === "string" ? rec.row.name : "";
  const looseName = normalizeLoose(rawName);
  const d = rec.parsedDetail ?? {};
  const printedCategory = asCardCategory(rec.row.card_type);
  const findings: Finding[] = [];
  const rawSlots: RawSlotRecord[] = [];
  const grantedPowers: GrantedPowerClue[] = [];

  const pushFinding = (
    slotKey: string | null,
    fieldPath: string,
    code: string,
    severity: Finding["severity"],
    message: string,
    rawValue: unknown,
  ): void => {
    findings.push({
      findingKey: `${printId}:${slotKey ?? "print"}:${fieldPath}:${code}`,
      printId,
      slotKey,
      fieldPath,
      code,
      severity,
      message,
      rawValue,
    });
  };

  if (
    rec.crossLocationIssues.length ||
    !rec.parsedDetail ||
    printedCategory === "unknown" ||
    !looseName
  ) {
    pushFinding(
      null,
      "identity",
      rec.crossLocationIssues.length ? "cross_location_mismatch" : "invalid_print_identity",
      "blocking_print",
      rec.crossLocationIssues.join("; ") || "Incomplete print identity",
      { id: rec.row.id, issues: rec.crossLocationIssues, detailParseError: rec.detailParseError },
    );
    return {
      printId,
      rawName,
      looseName,
      findings,
      rawSlots,
      grantedPowers,
      ruleSignals: [],
      baseFacts: {
        printedCategory: "unknown",
        hp: null,
        hpMissingness: "unparseable",
        attributeCode: null,
        attributeName: null,
        attributeSource: "missing",
        evolveText: null,
        retreatCost: null,
        retreatMissingness: "unparseable",
        weaknessType: null,
        weaknessFormula: null,
        weaknessPairStatus: "both_empty",
        resistanceType: null,
        resistanceFormula: null,
        resistancePairStatus: "both_empty",
        regulationMarkText: null,
        hasTrainerHpClue: false,
        currentRoleClues: [],
      },
    };
  }
  function block(path: string, code: string, raw: unknown, slot: string | null = null) {
    pushFinding(slot, path, code, "blocking_print", code + " at " + path, raw ?? null);
  }
  for (const uk of rec.unknownKeys)
    block(
      uk,
      "unknown_source_key",
      (uk.startsWith("list.") ? rec.parsedList : d)?.[uk.slice(uk.indexOf(".") + 1)],
    );
  const arrayItems = (field: string, allowed: string[], required: string[]) => {
    const path = "detail." + field;
    const arr = d[field];
    if (!Array.isArray(arr)) {
      if (field in d) block(path, "invalid_array", arr);
      return [];
    }
    return arr.flatMap((entry: unknown, index: number) => {
      const itemPath = path + "[" + (index + 1) + "]";
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        block(itemPath, "invalid_array_member", entry);
        return [];
      }
      const item = entry as Record<string, unknown>;
      for (const key of Object.keys(item)) {
        if (!allowed.includes(key)) block(itemPath + "." + key, "unknown_source_key", item[key]);
        else if (typeof item[key] !== "string" || !normalizeLoose(item[key]))
          block(itemPath + "." + key, "invalid_slot_field", item[key]);
      }
      for (const key of required) {
        if (!(key in item)) block(itemPath + "." + key, "missing_slot_field", null);
      }
      return [{ item, order: index + 1, path: itemPath }];
    });
  };
  if (
    "cardTypeText" in d &&
    d["cardTypeText"] !== { pokemon: "宝可梦", trainer: "训练家", energy: "能量" }[printedCategory]
  )
    block("detail.cardTypeText", "category_label_conflict", d["cardTypeText"]);
  for (const key of [
    "ruleText",
    "regulationMarkText",
    "regulationMark",
    "evolveText",
    "pokemonCategory",
    "trainerType",
    "trainerTypeText",
    "energyType",
    "energyTypeText",
    "weaknessType",
    "weaknessFormula",
    "resistanceType",
    "resistanceFormula",
  ]) {
    if (key in d && typeof d[key] !== "string")
      block("detail." + key, "invalid_field_type", d[key]);
  }
  for (const [category, keys] of [
    ["trainer", ["trainerType", "trainerTypeText"]],
    ["energy", ["energyType", "energyTypeText"]],
    ["pokemon", ["pokemonType"]],
  ] as const) {
    if (printedCategory !== category)
      for (const key of keys) if (key in d) block("detail." + key, "incompatible_subtype", d[key]);
  }
  for (const [key, separator, maximum] of [
    ["pokemonType", "|", 12],
    ["specialCard", ",", 9],
  ] as const) {
    if (!(key in d)) continue;
    const raw = d[key];
    const values = typeof raw === "string" ? raw.split(separator) : [];
    if (
      !values.length ||
      values.some((v) => !/^([1-9]|1[0-2])$/.test(v) || Number(v) > maximum) ||
      values.length !== new Set(values).size
    )
      block("detail." + key, "invalid_signal_codes", raw);
  }
  for (const key of ["weaknessType", "resistanceType"]) {
    if (typeof d[key] === "string" && !/^(?:[1-9]|1[01])$/.test(d[key]))
      block("detail." + key, "invalid_defense_type", d[key]);
  }
  if (typeof d["weaknessFormula"] === "string" && !["×2", "+20"].includes(d["weaknessFormula"]))
    block("detail.weaknessFormula", "invalid_weakness_formula", d["weaknessFormula"]);
  if (
    typeof d["resistanceFormula"] === "string" &&
    !["-20", "-30", ""].includes(d["resistanceFormula"])
  )
    block("detail.resistanceFormula", "invalid_resistance_formula", d["resistanceFormula"]);
  if ("commodityList" in d)
    arrayItems(
      "commodityList",
      ["commodityName", "commodityCode"],
      ["commodityCode", "commodityName"],
    );
  // Base facts
  const hpRes = classifyNumberMissingness(d, "hp");
  const retreatRes = classifyNumberMissingness(d, "retreatCost");
  const evolveRes = classifyStringMissingness(d, "evolveText");
  const regMarkRes = classifyStringMissingness(d, "regulationMarkText");
  const rawAttrRes = classifyStringMissingness(d, "attribute");

  if (
    (printedCategory === "pokemon" || "hp" in d) &&
    (typeof d["hp"] !== "number" || hpRes.value === null || hpRes.value <= 0)
  )
    block("detail.hp", "invalid_hp", d["hp"]);
  if (
    "retreatCost" in d &&
    (typeof d["retreatCost"] !== "number" || retreatRes.value === null || retreatRes.value < 0)
  )
    block("detail.retreatCost", "invalid_retreat_cost", d["retreatCost"]);
  if (
    printedCategory === "pokemon" &&
    ![
      "基础",
      "1阶进化",
      "2阶进化",
      "V进化",
      "V-UNION",
      "传说",
      "LV.X",
      "M进化",
      "BREAK进化",
    ].includes(evolveRes.value ?? "")
  )
    block("detail.evolveText", "invalid_stage", d["evolveText"]);
  if ((printedCategory === "pokemon" || "attribute" in d) && rawAttrRes.missingness !== "present")
    block("detail.attribute", "invalid_attribute", d["attribute"]);
  const wt = classifyStringMissingness(d, "weaknessType", true);
  const wf = classifyStringMissingness(d, "weaknessFormula", true);
  const hasWt = wt.missingness === "present";
  const hasWf = wf.missingness === "present";
  const weaknessPairStatus: BaseFacts["weaknessPairStatus"] =
    hasWt && hasWf ? "complete" : !hasWt && !hasWf ? "both_empty" : "partial_anomaly";
  if (weaknessPairStatus === "partial_anomaly") {
    pushFinding(
      null,
      "detail.weakness",
      "weakness_pair_incomplete",
      "blocking_print",
      `Weakness pair incomplete: type=${String(wt.value)} formula=${String(wf.value)}`,
      { weaknessType: wt.value, weaknessFormula: wf.value },
    );
  }

  const rt = classifyStringMissingness(d, "resistanceType", true);
  const rf = classifyStringMissingness(d, "resistanceFormula", true);
  const hasRt = rt.missingness === "present";
  const hasRf = rf.missingness === "present";
  let resistancePairStatus: BaseFacts["resistancePairStatus"] = "both_empty";
  if (hasRt && hasRf) {
    resistancePairStatus = "complete";
  } else if (!hasRt && rf.missingness === "empty_or_whitespace") {
    resistancePairStatus = "empty_string_formula";
  } else if (hasRt || hasRf) {
    resistancePairStatus = "partial_anomaly";
    pushFinding(
      null,
      "detail.resistance",
      "resistance_pair_incomplete",
      "blocking_print",
      `Resistance pair incomplete: type=${String(rt.value)} formula=${String(rf.value)}`,
      { resistanceType: rt.value, resistanceFormula: rf.value },
    );
  }

  if (
    printedCategory === "pokemon" &&
    retreatRes.missingness !== "present" &&
    retreatRes.missingness !== "explicit_zero"
  ) {
    pushFinding(
      null,
      "detail.retreatCost",
      "missing_retreat_cost",
      "blocking_print",
      `Pokemon print ${printId} missing valid retreatCost (${retreatRes.missingness})`,
      d["retreatCost"] ?? null,
    );
  }

  // Attribute resolution (handles Basic Energy name-map & conflict check P18)
  let attributeCode: EnergyAttributeCode | null = null;
  let attributeName: EnergyAttributeName | null = null;
  let attributeSource: BaseFacts["attributeSource"] = "missing";

  const rawAttrInt =
    rawAttrRes.missingness === "present" && rawAttrRes.value && /^[1-9]\d*$/.test(rawAttrRes.value)
      ? Number(rawAttrRes.value)
      : null;
  const expectedBasicCode = Object.hasOwn(BASIC_ENERGY_ATTRIBUTE_BY_NAME, rawName)
    ? BASIC_ENERGY_ATTRIBUTE_BY_NAME[rawName]!
    : null;
  const isBasicEnergy =
    printedCategory === "energy" && d["energyType"] === "1" && d["energyTypeText"] === "基本能量";
  if (printedCategory === "energy") {
    const special = d["energyType"] === "2" && d["energyTypeText"] === "特殊能量";
    if ((!isBasicEnergy && !special) || isBasicEnergy !== (expectedBasicCode !== null))
      block("detail.energyType", "energy_classification_conflict", {
        name: rawName,
        code: d["energyType"],
        label: d["energyTypeText"],
      });
    if (
      !isBasicEnergy &&
      (typeof d["ruleText"] !== "string" ||
        !normalizeLoose(d["ruleText"].replaceAll("|", "")) ||
        isWholeFieldSentinel(d["ruleText"]))
    )
      block("detail.ruleText", "special_energy_missing_body", d["ruleText"]);
  }
  if (rawAttrInt !== null && VALID_ENERGY_CODES.has(rawAttrInt)) {
    if (isBasicEnergy && expectedBasicCode !== null && rawAttrInt !== expectedBasicCode) {
      attributeSource = "conflict";
      pushFinding(
        null,
        "detail.attribute",
        "basic_energy_attribute_conflict",
        "blocking_print",
        `Basic energy '${rawName}' has conflicting raw attribute ${rawAttrInt} vs expected ${expectedBasicCode}`,
        rawAttrRes.value,
      );
    } else {
      attributeCode = rawAttrInt as EnergyAttributeCode;
      attributeName = ENERGY_ATTRIBUTE_BY_CODE[attributeCode];
      attributeSource = "raw";
    }
  } else if (rawAttrRes.missingness === "present") {
    attributeSource = "conflict";
    pushFinding(
      null,
      "detail.attribute",
      "unknown_attribute_code",
      "blocking_print",
      `Unknown attribute code '${String(rawAttrRes.value)}'`,
      rawAttrRes.value,
    );
  } else if (
    isBasicEnergy &&
    expectedBasicCode !== null &&
    rawAttrRes.missingness === "missing_key"
  ) {
    attributeCode = expectedBasicCode;
    attributeName = ENERGY_ATTRIBUTE_BY_CODE[expectedBasicCode];
    attributeSource = "basic_energy_name_map";
  }

  const ruleSignals = detectRuleSignals(rawName, printedCategory, d);
  const currentRoleClues: string[] = [];
  const hasTrainerHpClue =
    printedCategory === "trainer" &&
    (hpRes.missingness === "present" || hpRes.missingness === "explicit_zero");
  if (hasTrainerHpClue) currentRoleClues.push("trainer_with_hp_in_play_clue");

  // 1) Normal Attacks (`abilityItemList`) — preserve exact array order (P12)
  const rawAttacks = arrayItems(
    "abilityItemList",
    ["abilityName", "abilityText", "abilityDamage", "abilityCost"],
    ["abilityName", "abilityText", "abilityDamage"],
  );
  if (printedCategory === "pokemon" && !rawAttacks.length)
    block("detail.abilityItemList", "missing_attack_slots", d["abilityItemList"]);
  for (const { item: atk, order, path } of rawAttacks) {
    const nameRes = classifyStringMissingness(atk, "abilityName", true);
    const textRes = classifyStringMissingness(atk, "abilityText", true);
    const cost = parseAttackCost(atk, "abilityCost");
    const damage = parseLiteralDamage(atk, "abilityDamage");

    const hasTextBody = textRes.missingness === "present";
    const kind = hasTextBody ? "E" : "D";
    const slotKey = `${printId}:${kind}:${order}`;

    let textlessSubtype: RawSlotRecord["textlessSubtype"];
    if (!hasTextBody) {
      if (
        nameRes.missingness === "sentinel" &&
        damage.missingness === "sentinel" &&
        textRes.missingness === "sentinel"
      ) {
        textlessSubtype = "placeholder";
        pushFinding(
          slotKey,
          path,
          "attack_placeholder_slot",
          "review_notice",
          "Retain placeholder for review only. Never create an attack from this slot.",
          atk,
        );
      } else if (damage.kind === "sentinel") {
        textlessSubtype = "named_no_damage";
        pushFinding(
          slotKey,
          path,
          "attack_named_no_damage",
          "blocking_print",
          `Textless attack '${String(nameRes.value)}' has no damage literal`,
          atk,
        );
      } else if (cost.missingness === "missing_key" || cost.missingness === "explicit_null") {
        textlessSubtype = "numeric_missing_cost";
        pushFinding(
          slotKey,
          `${path}.abilityCost`,
          "attack_numeric_missing_cost",
          "blocking_print",
          `Numeric textless attack '${String(nameRes.value)}' is missing cost`,
          cost.raw,
        );
      } else {
        textlessSubtype = "numeric_with_cost";
      }
    } else if (cost.missingness === "missing_key" || cost.missingness === "explicit_null") {
      pushFinding(
        slotKey,
        `${path}.abilityCost`,
        "attack_missing_cost",
        "blocking_print",
        `Attack '${String(nameRes.value)}' is missing abilityCost`,
        cost.raw,
      );
    }

    if (cost.missingness === "sentinel" || cost.missingness === "empty_or_whitespace")
      block(path + ".abilityCost", "attack_cost_malformed", cost.raw, slotKey);
    if (cost.hasTrailingEmpty || cost.hasMixedSentinel) {
      pushFinding(
        slotKey,
        `${path}.abilityCost`,
        "attack_cost_malformed",
        "blocking_print",
        `Malformed attack cost '${String(cost.raw)}'`,
        cost.raw,
      );
    }
    if (cost.hasCode12) {
      pushFinding(
        slotKey,
        `${path}.abilityCost`,
        "attack_cost_code12",
        "blocking_print",
        `Attack cost contains unverified code 12 ('${String(cost.raw)}')`,
        cost.raw,
      );
    } else if (cost.unknownTokens.length > 0 && !cost.hasTrailingEmpty && !cost.hasMixedSentinel) {
      pushFinding(
        slotKey,
        `${path}.abilityCost`,
        "attack_cost_unknown_token",
        "blocking_print",
        `Attack cost contains unknown token(s): ${cost.unknownTokens.join(",")}`,
        cost.raw,
      );
    }
    if (damage.kind === "invalid") {
      pushFinding(
        slotKey,
        `${path}.abilityDamage`,
        "attack_damage_unparseable",
        "blocking_print",
        `Unparseable damage literal '${String(damage.raw)}'`,
        damage.raw,
      );
    }

    if (nameRes.missingness === "sentinel" && textlessSubtype !== "placeholder")
      block(path + ".abilityName", "invalid_attack_name", nameRes.value, slotKey);
    const catalogSignature =
      kind === "E"
        ? JSON.stringify([
            "E",
            normalizeLoose(nameRes.value ?? ""),
            cost.raw ?? "",
            damage.raw ?? "",
            normalizeLoose(textRes.value ?? ""),
          ])
        : JSON.stringify([
            "D",
            nameRes.value ?? "",
            cost.raw ?? "",
            damage.raw ?? "",
            textRes.missingness === "sentinel" ? textRes.value : "",
          ]);

    const slotRec: RawSlotRecord = {
      slotKey,
      printId,
      kind,
      originalOrder: order,
      sourceFieldPath: path,
      rawName: nameRes.value,
      rawText: textRes.value,
      cost,
      damage,
      sentinelRaw: textRes.missingness === "sentinel" ? textRes.value : null,
      catalogSignature,
      ...(textlessSubtype ? { textlessSubtype } : {}),
      ...(textlessSubtype === "placeholder" ? { disposition: "non_action" as const } : {}),
    };
    rawSlots.push(slotRec);
  }

  // 2) Abilities (`cardFeatureItemList`) — scan across ALL printed categories (captures Fossils 13066-13068!)
  const rawFeatures = arrayItems(
    "cardFeatureItemList",
    ["featureName", "featureDesc"],
    ["featureName", "featureDesc"],
  );
  if (
    "featureFlag" in d &&
    (rawFeatures.length
      ? d["featureFlag"] !== "1"
      : d["featureFlag"] !== "0" && d["featureFlag"] !== "2")
  )
    block("detail.featureFlag", "feature_flag_conflict", d["featureFlag"]);
  for (const { item: feat, order, path } of rawFeatures) {
    const slotKey = `${printId}:F:${order}`;
    const fName = typeof feat["featureName"] === "string" ? feat["featureName"] : null;
    const fDesc = typeof feat["featureDesc"] === "string" ? feat["featureDesc"] : null;

    rawSlots.push({
      slotKey,
      printId,
      kind: "F",
      originalOrder: order,
      sourceFieldPath: path,
      rawName: fName,
      rawText: fDesc,
      catalogSignature: JSON.stringify(["F", fName, fDesc]),
    });
  }

  // 3) Native VSTAR Powers (`skills[]`)
  const rawSkills = arrayItems(
    "skills",
    ["related", "type", "name", "desc", "cost", "damage"],
    ["related", "type", "name", "desc"],
  );
  for (const { item: sk, order, path } of rawSkills) {
    const slotKey = `${printId}:V:${order}`;
    const skType =
      sk["type"] === "ability" ? "attack" : sk["type"] === "feature" ? "feature" : "unknown";
    const skName = typeof sk["name"] === "string" ? sk["name"] : "";
    const skDesc = typeof sk["desc"] === "string" ? sk["desc"] : "";

    if (sk["related"] !== "vstar" || !ruleSignals.some((signal) => signal.id === "R04"))
      block(path + ".related", "invalid_power_identity", sk["related"], slotKey);
    if (skType === "feature" && ("cost" in sk || "damage" in sk))
      block(path, "unexpected_feature_attack_fields", sk, slotKey);
    let cost: ParsedCost | undefined;
    let damage: ParsedDamage | undefined;
    if (skType === "attack") {
      cost = parseAttackCost(sk, "cost");
      damage = parseLiteralDamage(sk, "damage");
      if (cost.missingness === "missing_key" || cost.missingness === "explicit_null") {
        pushFinding(
          slotKey,
          `${path}.cost`,
          "vstar_attack_missing_cost",
          "blocking_print",
          `Native VSTAR attack power '${skName}' is missing cost`,
          cost.raw,
        );
      } else if (!cost.parseComplete)
        block(path + ".cost", "vstar_attack_invalid_cost", sk["cost"], slotKey);
      if (
        "damage" in sk &&
        (damage.kind === "invalid" || damage.missingness === "empty_or_whitespace")
      )
        block(path + ".damage", "vstar_attack_invalid_damage", sk["damage"], slotKey);
    } else if (skType === "unknown") {
      pushFinding(
        slotKey,
        `${path}.type`,
        "vstar_unknown_form",
        "blocking_print",
        `Native skill has unknown type '${JSON.stringify(sk["type"])}'`,
        sk["type"],
      );
    }

    rawSlots.push({
      slotKey,
      printId,
      kind: "V",
      originalOrder: order,
      sourceFieldPath: path,
      rawName: skName,
      rawText: skDesc,
      powerForm: skType,
      ...(cost ? { cost } : {}),
      ...(damage ? { damage } : {}),
      catalogSignature: JSON.stringify([
        "V",
        sk["related"] ?? "",
        sk["type"] ?? "",
        skName,
        skDesc,
        cost?.raw ?? null,
        damage?.raw ?? null,
      ]),
    });
  }

  // R04 VSTAR print missing native skills slot (e.g., 10205 洗翠 黏美龙VSTAR — never borrow from 10234! P17)
  if (ruleSignals.some((s) => s.id === "R04") && rawSkills.length === 0) {
    pushFinding(
      null,
      "detail.skills",
      "vstar_missing_native_power",
      "blocking_print",
      `VSTAR print ${printId} ('${rawName}') has no native skills[] entry`,
      d["skills"] ?? null,
    );
  }

  // R03 VMAX reward anomaly check (e.g., 11161 捷拉奥拉VMAX writes 2 instead of 3, P26)
  if (ruleSignals.some((s) => s.id === "R03")) {
    const rawRule = typeof d["ruleText"] === "string" ? d["ruleText"] : "";
    const normRule = normalizeRuleText(rawRule);
    if (normRule.includes("当宝可梦VMAX昏厥时") && !normRule.includes("拿取3张奖赏卡")) {
      pushFinding(
        null,
        "detail.ruleText",
        "vmax_reward_text_anomaly",
        "blocking_print",
        `VMAX print ${printId} ('${rawName}') ruleText does not specify 3 prize cards`,
        rawRule,
      );
    }
  }

  // 4) Trainer main body + embedded granted VSTAR powers (e.g., 11000 森林封印石)
  let trainer: TrainerClassificationResult | undefined;
  if (printedCategory === "trainer") {
    const rawRuleText = typeof d["ruleText"] === "string" ? d["ruleText"] : null;
    const rawTrainerCode = typeof d["trainerType"] === "string" ? d["trainerType"] : null;
    const rawTrainerLabel = typeof d["trainerTypeText"] === "string" ? d["trainerTypeText"] : null;

    trainer = classifyAndSegmentTrainer(rawRuleText, rawTrainerCode, rawTrainerLabel);
    const slotKey = `${printId}:T:1`;

    if (trainer.adoptedSubtype === "unclassified") {
      pushFinding(
        slotKey,
        "detail.trainerType",
        "trainer_unclassified",
        "blocking_print",
        `Trainer print ${printId} ('${rawName}') could not be classified (code=${String(rawTrainerCode)})`,
        { trainerType: rawTrainerCode, trainerTypeText: rawTrainerLabel },
      );
    }
    if (trainer.missingProprietaryBody || isWholeFieldSentinel(trainer.cleanBodyKey)) {
      pushFinding(
        slotKey,
        "detail.ruleText",
        "trainer_missing_proprietary_body",
        "blocking_print",
        `Trainer print ${printId} ('${rawName}') has no proprietary effect body after stripping boilerplate`,
        rawRuleText,
      );
    }
    if (trainer.conflicts.length) {
      pushFinding(
        slotKey,
        "detail.ruleText",
        "trainer_classification_conflict",
        "blocking_print",
        trainer.conflicts.join("; "),
        rawRuleText,
      );
    }

    if (trainer.adoptedSubtype === "pokemon_tool" && trainer.conflicts.length === 0) {
      for (const segment of trainer.segments) {
        if (segment.role !== "proprietary_body") continue;
        const grant = extractGrant(printId, segment);
        if (!grant) {
          if (
            /可以使用(?:这个(?:【VSTAR】|VSTAR)力量|这张卡牌上的(?:GX)?招式)/u.test(segment.rawText)
          )
            block("detail.ruleText", "unrecognized_grant", segment, slotKey);
          continue;
        }
        grantedPowers.push(grant);
        const expected = grant.powerKind.startsWith("vstar")
          ? "vstar"
          : grant.powerKind === "gx_attack"
            ? "gx"
            : null;
        if (
          !grant.name ||
          !grant.effect ||
          grant.sharedLimit !== expected ||
          (!grant.symbols && grant.powerKind !== "vstar_feature")
        )
          block("detail.ruleText", "incomplete_grant", segment, slotKey);
      }
    }

    rawSlots.push({
      slotKey,
      printId,
      kind: "T",
      originalOrder: 1,
      sourceFieldPath: "detail.ruleText",
      rawName,
      rawText: rawRuleText,
      catalogSignature: JSON.stringify(["T", rawName, trainer.legacyBodyKey]),
      cleanCatalogSignature: JSON.stringify(["T", rawName, trainer.cleanBodyKey]),
    });
  }

  // 5) Energy main body (Basic Energy B vs Special Energy N)
  if (printedCategory === "energy") {
    const rawRuleText = typeof d["ruleText"] === "string" ? d["ruleText"] : null;
    if (isBasicEnergy) {
      rawSlots.push({
        slotKey: `${printId}:B:1`,
        printId,
        kind: "B",
        originalOrder: 1,
        sourceFieldPath: "detail.energyType",
        rawName,
        rawText: rawRuleText,
        catalogSignature: JSON.stringify(["B", rawName]),
      });
    } else {
      const normBody = normalizeLoose((rawRuleText ?? "").replaceAll("|", ""));
      rawSlots.push({
        slotKey: `${printId}:N:1`,
        printId,
        kind: "N",
        originalOrder: 1,
        sourceFieldPath: "detail.ruleText",
        rawName,
        rawText: rawRuleText,
        catalogSignature: JSON.stringify(["N", rawName, rawRuleText ?? ""]),
        cleanCatalogSignature: JSON.stringify(["N", rawName, normBody]),
      });
    }
  }

  const baseFacts: BaseFacts = {
    printedCategory,
    hp: hpRes.value,
    hpMissingness: hpRes.missingness,
    attributeCode,
    attributeName,
    attributeSource,
    evolveText: evolveRes.value,
    retreatCost: retreatRes.value,
    retreatMissingness: retreatRes.missingness,
    weaknessType: wt.value,
    weaknessFormula: wf.value,
    weaknessPairStatus,
    resistanceType: rt.value,
    resistanceFormula: rf.value,
    resistancePairStatus,
    regulationMarkText: regMarkRes.value,
    hasTrainerHpClue,
    currentRoleClues,
  };

  return {
    printId,
    rawName,
    looseName,
    baseFacts,
    rawSlots,
    ...(trainer ? { trainer } : {}),
    grantedPowers,
    ruleSignals,
    findings,
  };
}
