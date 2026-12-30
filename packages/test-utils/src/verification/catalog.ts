import { summaryBehavior } from "@open-poke-dojo/cards";
import { cardAttribute } from "@open-poke-dojo/cards";
import {
  clone,
  scriptId,
  lookup,
  type MatchContentBundle,
  type CardDefinition,
  type GameplayCardId,
  type CardDefinitionId,
  type EnergyAttributeCode,
} from "@open-poke-dojo/engine";
import { stage3Content } from "./stage3.js";
import type { CardCatalogEntry } from "@open-poke-dojo/cards";
// Local verification set. Synthetic prints and attacks have no official admission.
const content = clone(stage3Content);
content.version = "local-stage4-v1";
function identity(id: string, name: string) {
  const gameplayId = ("local-" + id.slice(3)) as GameplayCardId;
  content.prints[id] = { printId: id, gameplayId };
  return { gameplayId, name, definitionId: ("local-v1-" + id.slice(3)) as CardDefinitionId };
}
type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
function add(
  id: string,
  name: string,
  attribute: EnergyAttributeCode,
  hp: number,
  fields: Partial<Pokemon> = {},
) {
  const key = identity(id, name);
  content.definitions[key.gameplayId] = {
    ...key,
    category: "pokemon",
    basic: true,
    stage: "basic",
    attribute,
    hp,
    retreat: 1,
    weakness: null,
    resistance: null,
    abilities: [],
    attacks: [],
    ...fields,
  };
}
add("cn:32001", "小火龙", 2, 70);
add("cn:32002", "火恐龙", 2, 100, { basic: false, stage: "stage1", evolvesFrom: "小火龙" });
add("cn:32003", "喷火龙ex", 2, 330, {
  basic: false,
  stage: "stage2",
  evolvesFrom: "火恐龙",
  skipFrom: "小火龙",
  hasRuleBox: true,
  ruleTags: ["ex"],
  prizes: 2,
  retreat: 2,
});
add("cn:32004", "拉鲁拉丝", 5, 70);
add("cn:32005", "强颚鸡母虫", 1, 60);
add("cn:32006", "土居忍士", 1, 60);
const nest = identity("cn:32007", "巢穴球");
content.definitions[nest.gameplayId] = {
  ...nest,
  category: "trainer",
  requires: "deck",
  subtype: "item",
  effect: [{ kind: "search_deck", max: 1, filter: "bench_basic" }, { kind: "shuffle_deck" }],
};
Object.assign(lookup(content, "cn:31029"), {
  basic: false,
  stage: "stage1",
  evolvesFrom: "拉鲁拉丝",
  hp: 90,
});
lookup(content, "cn:30007").name = "多边兽2";
Object.assign(lookup(content, "cn:212"), { evolvesFrom: "多边兽2" });
Object.assign(lookup(content, "cn:12713"), { skipFrom: "拉鲁拉丝" });
function attack(id: string, name: string, damage: number, ...cost: EnergyAttributeCode[]) {
  const d = lookup(content, id);
  if (d.category === "pokemon") d.attacks.push({ id: "local-" + id.slice(3), name, damage, cost });
}
attack("cn:32001", "火花", 30, 2);
attack("cn:32002", "火焰", 60, 2, 11);
attack("cn:32003", "烈炎强攻", 180, 2, 2);
attack("cn:32004", "念力", 20, 5);
attack("cn:31029", "精神波", 50, 5);
attack("cn:12713", "奇迹之力", 190, 5, 5, 11);
attack("cn:16257", "伏特旋风", 140, 4, 11, 11);
attack("cn:30009", "撞击", 70, 11, 11);
attack("cn:30006", "撞击", 30, 11);
attack("cn:30007", "光束", 60, 11);
attack("cn:212", "逆转奇袭", 130, 11, 11, 11);
const standard = new Set([
  "cn:1",
  "cn:2",
  "cn:3",
  "cn:4",
  "cn:5",
  "cn:6",
  "cn:7",
  "cn:8",
  "cn:209",
  "cn:881",
  "cn:9001",
  "cn:9002",
  "cn:9181",
  "cn:11000",
  "cn:11005",
  "cn:12713",
  "cn:14368",
  "cn:14772",
  "cn:16257",
  "cn:16275",
  "cn:30008",
  "cn:30009",
  "cn:30021",
  "cn:31029",
  "cn:31031",
  "cn:32001",
  "cn:32002",
  "cn:32003",
  "cn:32004",
  "cn:32007",
]);
const expanded = new Set([
  ...standard,
  "cn:212",
  "cn:30006",
  "cn:30007",
  "cn:30003",
  "cn:30004",
  "cn:2542",
  "cn:30018",
  "cn:30016",
  "cn:12786",
  "cn:9003",
  "cn:13066",
  "cn:10234",
]);
for (const p of Object.values(content.prints))
  if (!expanded.has(p.printId)) delete content.prints[p.printId];
const admitted = new Set(Object.values(content.prints).map((p) => p.gameplayId));
for (const d of Object.values(content.definitions))
  if (!admitted.has(d.gameplayId)) delete content.definitions[d.gameplayId];
const colors = [
  "#64748B",
  "#66A941",
  "#E55232",
  "#359BD6",
  "#E5B522",
  "#9963B8",
  "#AD603C",
  "#344453",
  "#829199",
  "#DB8EB5",
  "#B39547",
  "#9299A3",
];
const descriptions: Record<string, string> = {
  "cn:881": "弃掉2张手牌，检索至多1张宝可梦并洗牌。",
  "cn:32007": "从牌库选择至多1张基础宝可梦放到备战区并洗牌。",
  "cn:9001": "弃掉手牌，抽7张。",
  "cn:9002": "交换自己的战斗宝可梦与备战宝可梦。",
  "cn:9003":
    "将对手的1只备战宝可梦与战斗宝可梦互换。若进行了互换，将自己的战斗宝可梦与备战宝可梦互换。",
  "cn:31031": "将对手的1只备战宝可梦换到战斗场。",
  "cn:30008": "从基础直接进化至对应的2阶。",
  "cn:30021": "最大HP增加50。",
  "cn:11000": "为V提供星耀炼金术。",
  "cn:11005": "备战区上限变为4只。",
  "cn:30018": "抽1张。",
  "cn:30016": "抽1张。",
  "cn:12713": "从弃牌区附着基本超能量并放置伤害指示物。",
  "cn:16275": "在战斗场压制对手战斗宝可梦的特性。",
  "cn:16257": "在战斗场压制有规则栏的非未来宝可梦的特性。",
  "cn:212": "进化时令对方退化。",
};
const attackText: Record<string, string> = {
  steel: "下个对手回合受到的伤害减少30。",
  plasma: "下个自己的回合不能使用招式。",
  E0030: "在对手的备战宝可梦身上分配2个伤害指示物。",
};
// CP49 freezes this public Stage 4 snapshot. Live UI faces can carry additive metadata.
export const CARD_CATALOG: Record<string, CardCatalogEntry> = {};
export const presentationCatalog: Record<string, CardCatalogEntry> = {};
for (const p of Object.values(content.prints)) {
  const id = p.printId,
    d = lookup(content, id),
    mon = d.category === "pokemon" ? d : d.asPokemon;
  const attribute = cardAttribute(d);
  p.formats = standard.has(id) ? ["standard", "expanded"] : ["expanded"];
  const face: CardCatalogEntry = {
    printId: id,
    gameplayId: d.gameplayId,
    name: d.name,
    category: d.category,
    formats: [...p.formats],
    ruleTags: d.ruleTags?.slice() ?? [],
    setCode: "OPD4",
    collectorNumber: id.slice(3),
    accentHex: colors[attribute ?? 0]!,
    ...(attribute ? { attribute } : {}),
    ...(mon ? { hp: mon.hp, stage: mon.stage ?? "basic", retreat: mon.retreat } : {}),
    ...(d.category === "trainer"
      ? {
          subtype: d.subtype,
          trainerText: descriptions[id] ?? (d.effect.map((n) => n.kind).join(" / ") || d.name),
        }
      : {}),
    attacksSummary: [...(mon?.attacks ?? []), ...(d.grantedAttacks ?? [])].map(
      ({ id, name, cost, damage, a5Effect }) => ({
        id,
        name,
        cost: [...cost],
        damage,
        text: attackText[id] ?? a5Effect?.map((n) => n.kind).join(" / ") ?? name,
      }),
    ),
    abilitiesSummary: [...(mon?.abilities ?? []), ...(d.grant ? [d.grant] : [])].map((a) => ({
      id: a.id,
      name: a.name,
      ...summaryBehavior(a),
      text: descriptions[id] ?? scriptId(a.script) ?? a.name,
    })),
  };
  presentationCatalog[id] = face;
  CARD_CATALOG[id] = face.abilitiesSummary.some((a) => a.behavior !== undefined)
    ? {
        ...face,
        abilitiesSummary: face.abilitiesSummary.map(({ id, name, text }) => ({ id, name, text })),
      }
    : face;
}
function freezeContent(value: unknown) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return;
  for (const child of Object.values(value)) freezeContent(child);
  Object.freeze(value);
}
freezeContent(content);
freezeContent(CARD_CATALOG);
freezeContent(presentationCatalog);
export const standardPlayableContent: MatchContentBundle = content;
