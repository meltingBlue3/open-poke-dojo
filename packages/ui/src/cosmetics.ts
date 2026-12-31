export type CardBackId = "classic-blue" | "crimson-dojo" | "obsidian-tera" | "emerald-forest";
export type PlaymatId = "sunny-meadow" | "polar-starlight" | "blazing-dojo" | "dawn-minimal";
export type CoinId = "poke-gold" | "great-blue" | "ultra-black-gold" | "dojo-silver";
export type AvatarAttribute =
  | "grass"
  | "fire"
  | "water"
  | "lightning"
  | "psychic"
  | "fighting"
  | "dark"
  | "metal"
  | "fairy"
  | "dragon"
  | "colorless";

export interface CosmeticItem<T extends string> {
  id: T;
  name: string;
  subtitle: string;
  accentHex: string;
}

export interface PlaymatTheme extends CosmeticItem<PlaymatId> {
  tone: "dark" | "light";
  opponentGradient: string;
  playerGradient: string;
  dividerColor: string;
  surfaceTint: string;
  textColor: string;
}

export const CARD_BACK_OPTIONS: readonly CosmeticItem<CardBackId>[] = [
  { id: "classic-blue", name: "经典蓝球", subtitle: "经典深海蓝与能量环", accentHex: "#2D8AD3" },
  { id: "crimson-dojo", name: "绯红道馆", subtitle: "道馆纹章与炽红金边", accentHex: "#E04F33" },
  { id: "obsidian-tera", name: "暗夜太晶", subtitle: "曜石折面与太晶微光", accentHex: "#5B4B9E" },
  { id: "emerald-forest", name: "翡翠森林", subtitle: "常绿叶脉与玉石辉环", accentHex: "#2E8B57" },
] as const;

export const PLAYMAT_OPTIONS: readonly PlaymatTheme[] = [
  {
    id: "sunny-meadow",
    name: "晴空草地",
    subtitle: "清爽蓝天与青翠草场",
    tone: "light",
    accentHex: "#2ECC9A",
    opponentGradient: "linear-gradient(180deg, #6ebcf9 0%, #a6dcff 100%)",
    playerGradient: "linear-gradient(180deg, #b7f0d1 0%, #82daa8 100%)",
    dividerColor: "rgba(255, 255, 255, 0.72)",
    surfaceTint: "rgba(255, 255, 255, 0.28)",
    textColor: "#1b2a4a",
  },
  {
    id: "polar-starlight",
    name: "极夜星海",
    subtitle: "极光深蓝与星辉青紫",
    tone: "dark",
    accentHex: "#6D7CFF",
    opponentGradient: "linear-gradient(180deg, #1b2852 0%, #2f427d 100%)",
    playerGradient: "linear-gradient(180deg, #253d63 0%, #172742 100%)",
    dividerColor: "rgba(147, 197, 253, 0.45)",
    surfaceTint: "rgba(255, 255, 255, 0.12)",
    textColor: "#f0f6ff",
  },
  {
    id: "blazing-dojo",
    name: "炽焰道馆",
    subtitle: "赤陶暖光与琥珀木场",
    tone: "light",
    accentHex: "#E04F33",
    opponentGradient: "linear-gradient(180deg, #f3a683 0%, #f7d794 100%)",
    playerGradient: "linear-gradient(180deg, #fce3b4 0%, #f3b57c 100%)",
    dividerColor: "rgba(255, 255, 255, 0.65)",
    surfaceTint: "rgba(255, 255, 255, 0.26)",
    textColor: "#2d1a14",
  },
  {
    id: "dawn-minimal",
    name: "晨曦极简",
    subtitle: "浅灰冷调与纯粹极简",
    tone: "light",
    accentHex: "#64748B",
    opponentGradient: "linear-gradient(180deg, #dbe4f2 0%, #ecf2fa 100%)",
    playerGradient: "linear-gradient(180deg, #edf2f7 0%, #d9e2ef 100%)",
    dividerColor: "rgba(27, 42, 74, 0.16)",
    surfaceTint: "rgba(255, 255, 255, 0.45)",
    textColor: "#1b2a4a",
  },
] as const;

export const COIN_OPTIONS: readonly CosmeticItem<CoinId>[] = [
  { id: "poke-gold", name: "精灵球金", subtitle: "暖金浮雕与经典环线", accentHex: "#E6B422" },
  { id: "great-blue", name: "超级球蓝", subtitle: "深海钴蓝与双翼赤纹", accentHex: "#2D8AD3" },
  {
    id: "ultra-black-gold",
    name: "高级球黑金",
    subtitle: "曜黑拉丝与鎏金拱纹",
    accentHex: "#1B2A4A",
  },
  { id: "dojo-silver", name: "道馆极简银", subtitle: "冷冽铂银与几何道馆印", accentHex: "#7D8B99" },
] as const;

export const AVATAR_OPTIONS: readonly {
  id: AvatarAttribute;
  name: string;
  hex: string;
  softHex: string;
}[] = [
  { id: "grass", name: "草之训练家", hex: "#4B9B42", softHex: "#E6F4E4" },
  { id: "fire", name: "炎之训练家", hex: "#E04F33", softHex: "#FDEAE6" },
  { id: "water", name: "水之训练家", hex: "#2D8AD3", softHex: "#E4F2FC" },
  { id: "lightning", name: "雷之训练家", hex: "#E6B422", softHex: "#FDF6DF" },
  { id: "psychic", name: "超能训练家", hex: "#9456B8", softHex: "#F2E9F8" },
  { id: "fighting", name: "格斗训练家", hex: "#C5692D", softHex: "#F9E7DB" },
  { id: "dark", name: "暗影训练家", hex: "#2D5361", softHex: "#E5ECEF" },
  { id: "metal", name: "钢之训练家", hex: "#7D8B99", softHex: "#E7ECEF" },
  { id: "fairy", name: "妖精训练家", hex: "#D67BA8", softHex: "#FBE8F1" },
  { id: "dragon", name: "龙之训练家", hex: "#A4A12E", softHex: "#F3F2D6" },
  { id: "colorless", name: "无色训练家", hex: "#949BA4", softHex: "#ECEFF2" },
] as const;

export function getPlaymatTheme(id: string): PlaymatTheme {
  return PLAYMAT_OPTIONS.find((item) => item.id === id) ?? PLAYMAT_OPTIONS[0]!;
}
