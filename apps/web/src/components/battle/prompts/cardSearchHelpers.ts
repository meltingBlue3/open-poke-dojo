import type { PlayerPrompt } from "@open-poke-dojo/engine";
import { fitsCardSelection } from "@open-poke-dojo/engine";
import type { BattleCatalog } from "../../../utils/battleHud";
import type { CardSearchCandidate } from "./CardSearchPromptModal";

const CATEGORY_ORDER: Record<string, number> = {
  pokemon: 0,
  trainer: 1,
  energy: 2,
};

const BUCKET_LABELS: Record<string, string> = {
  pokemon: "宝可梦",
  basic_pokemon: "基础宝可梦",
  basic_energy: "基本能量",
  special_energy: "特殊能量",
  energy: "能量",
  item: "物品",
  pokemon_tool: "宝可梦道具",
  supporter: "支援者",
  stadium: "竞技场",
  trainer: "训练家",
};

function bucketLabel(bucket: string): string {
  return BUCKET_LABELS[bucket] ?? "同类卡牌";
}

/**
 * Returns only non-obvious mechanical rules for the prompt; returns null when the
 * title, slot counter, and action button already communicate everything needed.
 */
export function selectionHint(p: PlayerPrompt, selected: readonly string[]): string | null {
  if (p.requiredCardGroup) {
    return `至少选择 ${p.requiredCardGroup.min} 张只能附于当前宝可梦的能量，确保其余能量可分配给另一只宝可梦`;
  }
  if (p.requiredUnits) {
    const units = selected.reduce(
      (sum, ref) => sum + (p.candidates?.find((c) => c.searchRef === ref)?.units ?? 0),
      0,
    );
    return `${units}/${p.requiredUnits} 个能量`;
  }
  switch (p.filterDesc) {
    case "look_trainer":
      return "展示所选训练家，其余卡牌洗回牌库";
    case "exchange_prize":
      return p.options.length ? "仅自己可见，可选 1 张基础宝可梦" : "没有基础宝可梦，仅重洗奖赏卡";
    case "attach_top_energy":
      return "其余加入手牌";
    case "attach_top_energy_shuffle":
      return "其余洗回牌库";
    case "search_deck_top":
      return "展示所选牌，洗切余牌后置于牌库顶";
    case "attach_distinct_energy":
    case "distinct_pokemon_types":
      return "每种属性最多 1 张";
    case "tag_team":
      return "可选择联手宝可梦或联手支援者";
    case "move_basic_energy":
      return "先选出能量，再选择接收宝可梦";
    case "one_per_category":
      return "每类最多选 1 张";
    default:
      break;
  }
  const limits = new Map<string, number>();
  for (const { bucket, bucketLimit } of p.candidates ?? []) {
    if (bucket && bucketLimit) limits.set(bucket, bucketLimit);
  }
  if (limits.size) {
    return Array.from(limits, ([bucket, n]) => `${bucketLabel(bucket)}最多 ${n} 张`).join("，");
  }
  return null;
}

export function promptStateKey(prompt: PlayerPrompt | null): string {
  if (!prompt) return "";
  return `${prompt.seat}:${prompt.generation}:${prompt.kind}:${prompt.options.join(",")}`;
}

export function toggleCardSearchRef(
  prompt: PlayerPrompt,
  prev: readonly string[],
  ref: string,
): string[] {
  if (prev.includes(ref)) {
    return prev.filter((x) => x !== ref);
  }
  const maxAllowed = prompt.exact ?? prompt.max;
  if (maxAllowed === 1 && prev.length === 1) {
    return fitsCardSelection(prompt, [ref], true) ? [ref] : [...prev];
  }
  return fitsCardSelection(prompt, [...prev, ref], true) ? [...prev, ref] : [...prev];
}

export function candidateDisabledReason(
  prompt: PlayerPrompt,
  selected: readonly string[],
  candRef: string,
): string | null {
  const maxAllowed = prompt.exact ?? prompt.max;
  if (maxAllowed === 1 && selected.length === 1) {
    return fitsCardSelection(prompt, [candRef], true) ? null : "不可选择";
  }
  if (fitsCardSelection(prompt, [...selected, candRef], true)) return null;
  if (selected.length >= maxAllowed) return "已达上限";
  const cand = prompt.candidates?.find((c) => c.searchRef === candRef);
  if (cand?.bucket) {
    const used = selected.filter(
      (r) => prompt.candidates?.find((c) => c.searchRef === r)?.bucket === cand.bucket,
    ).length;
    if (used >= (cand.bucketLimit ?? 1)) return "本类已满";
  }
  if (prompt.requiredUnits !== undefined) return "超出能量需求";
  return "不可同选";
}

export function filterAndSortCandidates(
  candidates: readonly CardSearchCandidate[],
  catalog: BattleCatalog,
  selectedSet: ReadonlySet<string>,
  category: string,
  sortByName: boolean,
): CardSearchCandidate[] {
  const indexed: { cand: CardSearchCandidate; index: number }[] = [];
  for (let index = 0; index < candidates.length; index++) {
    const cand = candidates[index]!;
    if (selectedSet.has(cand.searchRef)) continue;
    const card = cand.print === null ? undefined : catalog[cand.print];
    if (category !== "all" && card?.category !== category) continue;
    indexed.push({ cand, index });
  }
  if (!sortByName) return indexed.map((item) => item.cand);
  indexed.sort((a, b) => {
    const cardA = a.cand.print !== null ? catalog[a.cand.print] : undefined;
    const cardB = b.cand.print !== null ? catalog[b.cand.print] : undefined;
    const catA = cardA ? (CATEGORY_ORDER[cardA.category] ?? 9) : 9;
    const catB = cardB ? (CATEGORY_ORDER[cardB.category] ?? 9) : 9;
    if (catA !== catB) return catA - catB;
    const nameA = cardA?.name ?? a.cand.fallbackLabel;
    const nameB = cardB?.name ?? b.cand.fallbackLabel;
    const byName = nameA.localeCompare(nameB, "zh-Hans-CN");
    if (byName !== 0) return byName;
    const printA = a.cand.print ?? "";
    const printB = b.cand.print ?? "";
    if (printA !== printB) return printA.localeCompare(printB);
    return a.index - b.index;
  });
  return indexed.map((item) => item.cand);
}

export function computePickedPlaceholderCount(pickedCount: number, maxAllowed: number): number {
  if (maxAllowed <= 0) return 0;
  const targetSlots = Math.min(
    maxAllowed,
    Math.max(Math.min(maxAllowed, 3), pickedCount + (pickedCount < maxAllowed ? 1 : 0)),
  );
  return Math.max(0, targetSlots - pickedCount);
}
