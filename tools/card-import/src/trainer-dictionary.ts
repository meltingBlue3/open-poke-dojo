import type { TrainerSubtype } from "@open-poke-dojo/engine";
import { normalizeLoose } from "./text.js";
import type { TextSegment } from "./types.js";
/**
 * Audited Trainer standard rule sentence dictionary (Spec 13 Appendix 3 §1 & 04-trainer-cards.json).
 * Each entry matches against normalized text while preserving exact codepoint boundaries in raw ruleText.
 */
interface BoilerplateDef {
  readonly id: string;
  readonly role: TextSegment["role"];
  readonly subtype: TrainerSubtype;
  readonly position: "start" | "end" | "any";
  readonly normalizedForms: readonly string[];
}

export const TRAINER_BOILERPLATE_DICTIONARY: readonly BoilerplateDef[] = [
  {
    id: "tool_legacy_attach",
    role: "legacy_tool_attach_boilerplate",
    subtype: "pokemon_tool",
    position: "start",
    normalizedForms: [
      "宝可梦道具可以附着在自己的宝可梦身上。每只宝可梦身上只可以附着1张宝可梦道具,并保持附加状态。",
      "宝可梦道具可以附着在自己的宝可梦身上。每只宝可梦身上只可以附着1张宝可梦道具，并保持附加状态。",
    ].map(normalizeLoose),
  },
  {
    id: "tool_new_usage",
    role: "new_tool_boilerplate",
    subtype: "pokemon_tool",
    position: "end",
    normalizedForms: [
      "在自己的回合可以将任意张宝可梦道具卡,放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡,并保持附加状态。",
      "在自己的回合可以将任意张宝可梦道具卡，放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡，并保持附加状态。",
      "在自己的回合可以将任意张宝可梦道具卡放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡,并保持附加状态。",
      "在自己的回合可以将任意张宝可梦道具卡放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡，并保持附加状态。",
    ].map(normalizeLoose),
  },
  {
    id: "supporter_usage",
    role: "supporter_boilerplate",
    subtype: "supporter",
    position: "end",
    normalizedForms: [
      "在自己的回合只可以使用1张支援者卡。",
      "在自己的回合只可以使用1张支援者卡",
    ].map(normalizeLoose),
  },
  {
    id: "item_usage",
    role: "item_boilerplate",
    subtype: "item",
    position: "end",
    normalizedForms: ["在自己的回合可以使用任意张物品卡。"].map(normalizeLoose),
  },
  {
    id: "stadium_v1",
    role: "stadium_boilerplate",
    subtype: "stadium",
    position: "end",
    normalizedForms: [
      "在自己的回合只可以将1张竞技场卡放到战斗区旁。如果有别的名称的竞技场卡被放入场上,则将此卡放入弃牌区。",
      "在自己的回合只可以将1张竞技场卡放到战斗区旁。如果有别的名称的竞技场卡被放入场上，则将此卡放入弃牌区。",
    ].map(normalizeLoose),
  },
  {
    id: "stadium_v2",
    role: "stadium_boilerplate",
    subtype: "stadium",
    position: "end",
    normalizedForms: [
      "在自己的回合,可以将1张竞技场卡放于战斗场旁。如果有别的竞技场卡被放于场上的话,则将此卡放于弃牌区。无法将同名的竞技场卡放于场上。",
      "在自己的回合，可以将1张竞技场卡放于战斗场旁。如果有别的竞技场卡被放于场上的话，则将此卡放于弃牌区。无法将同名的竞技场卡放于场上。",
    ].map(normalizeLoose),
  },
  {
    id: "stadium_v3",
    role: "stadium_boilerplate",
    subtype: "stadium",
    position: "end",
    normalizedForms: [
      "在自己的回合,只可以将1张竞技场卡放置于战斗区旁。如果有别的名称的竞技场卡被放入场上,则将此卡放入弃牌区。",
      "在自己的回合，只可以将1张竞技场卡放置于战斗区旁。如果有别的名称的竞技场卡被放入场上，则将此卡放入弃牌区。",
    ].map(normalizeLoose),
  },
  {
    id: "stadium_v4",
    role: "stadium_boilerplate",
    subtype: "stadium",
    position: "end",
    normalizedForms: [
      "在自己的回合只可以将1张竞技场卡放置于战斗区旁。如果有别的名称的竞技场卡被放入场上,则将此卡放入弃牌区。",
      "在自己的回合只可以将1张竞技场卡放置于战斗区旁。如果有别的名称的竞技场卡被放入场上，则将此卡放入弃牌区。",
    ].map(normalizeLoose),
  },
  {
    id: "stadium_v5",
    role: "stadium_boilerplate",
    subtype: "stadium",
    position: "end",
    normalizedForms: [
      "在自己的回合只可以将1张竞技场卡放到于战斗区旁。如果有别的名称的竞技场卡被放入场上,则将此卡放入弃牌区。",
      "在自己的回合只可以将1张竞技场卡放到于战斗区旁。如果有别的名称的竞技场卡被放入场上，则将此卡放入弃牌区。",
    ].map(normalizeLoose),
  },
];
export const PRISM_STAR_FORMS = [
  "在1副卡组中只能放入1张同名的◇(棱镜之星)卡。这张卡牌不会被放入弃牌区,而会被放入放逐区。",
  "在1副卡组中只能放入1张同名的◇（棱镜之星）卡。这张卡牌不会被放入弃牌区，而会被放入放逐区。",
].map(normalizeLoose);

export const RAW_LABEL_TO_SUBTYPE: Readonly<Record<string, TrainerSubtype>> = {
  支援者: "supporter",
  物品: "item",
  宝可梦道具: "pokemon_tool",
  竞技场: "stadium",
};

export const RAW_CODE_TO_SUBTYPE: Readonly<Record<string, TrainerSubtype>> = {
  "1": "item",
  "2": "supporter",
  "3": "stadium",
  "4": "pokemon_tool",
};
