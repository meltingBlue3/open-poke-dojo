import type { PrintedCardCategory } from "@open-poke-dojo/engine";
import { normalizeRuleText } from "./text.js";
import type { RuleSignalHit, RuleSignalId } from "./types.js";
type Add = (id: RuleSignalId, evidence: string[], weakSignal?: boolean) => void;
function splitTokens(raw: string | null, separator: "|" | ","): string[] {
  if (!raw) return [];
  return raw
    .split(separator)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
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
  addGxAndBaseV(printedCategory, pokemonTypes, normRule, isTagTeam, add);
  addVForms(pokemonTypes, normRule, evolveText, specialCards, isTagTeam, add);
  addEx(printedCategory, cardName, pokemonTypes, specialCards, normRule, add);
  addOther(printedCategory, cardName, pokemonTypes, specialCards, pokemonCategory, evolveText, add);
  return hits;
}
function addGxAndBaseV(
  printedCategory: PrintedCardCategory | "unknown",
  pokemonTypes: Set<string>,
  normRule: string,
  isTagTeam: boolean,
  add: Add,
) {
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
}
function addVForms(
  pokemonTypes: Set<string>,
  normRule: string,
  evolveText: string,
  specialCards: Set<string>,
  isTagTeam: boolean,
  add: Add,
) {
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
}
function addEx(
  printedCategory: PrintedCardCategory | "unknown",
  cardName: string,
  pokemonTypes: Set<string>,
  specialCards: Set<string>,
  normRule: string,
  add: Add,
) {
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
}
function addOther(
  printedCategory: PrintedCardCategory | "unknown",
  cardName: string,
  pokemonTypes: Set<string>,
  specialCards: Set<string>,
  pokemonCategory: string,
  evolveText: string,
  add: Add,
) {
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
}
