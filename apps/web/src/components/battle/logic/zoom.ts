import type { CardZoomCollection, CardZoomItem, CardZoomItemGroup } from "@open-poke-dojo/ui";
import {
  buildHudFromProjectedEntity,
  type BattleCatalog,
  type ProjectedEntityShape,
} from "../../../utils/battleHud";

function formatStageBadge(stage?: string): string | undefined {
  switch (stage) {
    case "basic":
      return "基础";
    case "stage1":
      return "1 阶";
    case "stage2":
      return "2 阶";
    case "vstar":
      return "VSTAR";
    case "vmax":
      return "VMAX";
    case "vunion":
      return "V-UNION";
    case "restored":
      return "复原";
    default:
      return undefined;
  }
}

function collectForms(entity: ProjectedEntityShape, catalog: BattleCatalog): CardZoomItem[] {
  const items: CardZoomItem[] = [];
  // 1. Current top Pokémon form (+ sibling cards in the top layer, e.g. V-UNION parts)
  const topLayerIdx = entity.forms.length - 1;
  const topLayer = topLayerIdx >= 0 ? (entity.forms[topLayerIdx] ?? []) : [];
  const topPrimaryIdx = topLayer.indexOf(entity.print);
  const topCard = catalog[entity.print];
  let skippedPrimaryInTopLayer = false;

  if (topCard) {
    const badge =
      topLayer.length > 1
        ? `组合 ${(topPrimaryIdx >= 0 ? topPrimaryIdx : 0) + 1}/${topLayer.length}`
        : entity.forms.length > 1
          ? (formatStageBadge(topCard.stage) ?? "当前")
          : undefined;
    items.push({
      key: `pokemon-top-${entity.print}`,
      card: topCard,
      group: "pokemon",
      roleLabel: "当前形态",
      ...(badge ? { badge } : {}),
    });
  }

  topLayer.forEach((printId, cardIdx) => {
    if (!skippedPrimaryInTopLayer && printId === entity.print) {
      skippedPrimaryInTopLayer = true;
      return;
    }
    const card = catalog[printId];
    if (!card) return;
    const badge =
      topLayer.length > 1 ? `组合 ${cardIdx + 1}/${topLayer.length}` : formatStageBadge(card.stage);
    items.push({
      key: `pokemon-layer-${topLayerIdx}-${cardIdx}-${printId}`,
      card,
      group: "pokemon",
      roleLabel: "并列形态",
      ...(badge ? { badge } : {}),
    });
  });

  // 2. Lower evolution base layers (from immediately below top down to Basic)
  for (let layerIdx = entity.forms.length - 2; layerIdx >= 0; layerIdx -= 1) {
    const layer = entity.forms[layerIdx] ?? [];
    layer.forEach((printId, cardIdx) => {
      const card = catalog[printId];
      if (!card) return;
      const badge = formatStageBadge(card.stage);
      items.push({
        key: `base-${layerIdx}-${cardIdx}-${printId}`,
        card,
        group: "base",
        roleLabel: "进化底座",
        ...(badge ? { badge } : {}),
      });
    });
  }

  return items;
}

function collectAttachments(
  entity: ProjectedEntityShape,
  catalog: BattleCatalog,
  toolsSuppressed: boolean,
): CardZoomItem[] {
  const items: CardZoomItem[] = [];
  // 3. Attached Pokémon Tools & 4. Attached Energies / other attachments (strictly by Current Role)
  const toolItems: CardZoomItem[] = [];
  const energyItems: CardZoomItem[] = [];

  entity.attachments.forEach((printId, idx) => {
    const card = catalog[printId];
    if (!card) return;
    const role = entity.roles[idx];
    if (role === "pokemon_tool") {
      toolItems.push({
        key: `tool-${idx}-${printId}`,
        card,
        group: "tool",
        roleLabel: "宝可梦道具",
        ...(toolsSuppressed ? { badge: "道具失效" } : {}),
        dimmed: toolsSuppressed,
      });
      return;
    }

    const isEnergyRole = role === "basic_energy" || role === "special_energy";
    const projectedUnits = entity.attachmentEnergyUnits?.[idx];
    const units = projectedUnits !== undefined ? projectedUnits : isEnergyRole ? 1 : 0;

    let roleLabel: string;
    if ((isEnergyRole || units > 0) && card.category !== "energy") {
      roleLabel = "充当能量";
    } else if (role === "basic_energy") {
      roleLabel = "基本能量";
    } else if (role === "special_energy") {
      roleLabel = "特殊能量";
    } else {
      roleLabel = "附着卡";
    }

    energyItems.push({
      key: `energy-${idx}-${printId}`,
      card,
      group: "energy",
      roleLabel,
      ...(units > 0 ? { badge: `提供 ${units} 能` } : {}),
    });
  });

  items.push(...toolItems, ...energyItems);

  return items;
}

function resolveInitialIndex(
  items: CardZoomItem[],
  focusGroup: CardZoomItemGroup | undefined,
  focusPrintId: number | undefined,
): number {
  let initialIndex = 0;
  if (focusGroup !== undefined && focusPrintId !== undefined) {
    const exact = items.findIndex(
      (item) => item.group === focusGroup && item.card.printId === focusPrintId,
    );
    if (exact >= 0) {
      initialIndex = exact;
    } else {
      const byGroup = items.findIndex((item) => item.group === focusGroup);
      if (byGroup >= 0) {
        initialIndex = byGroup;
      } else {
        const byPrint = items.findIndex((item) => item.card.printId === focusPrintId);
        if (byPrint >= 0) initialIndex = byPrint;
      }
    }
  } else if (focusGroup !== undefined) {
    const byGroup = items.findIndex((item) => item.group === focusGroup);
    if (byGroup >= 0) initialIndex = byGroup;
  } else if (focusPrintId !== undefined) {
    const byPrint = items.findIndex((item) => item.card.printId === focusPrintId);
    if (byPrint >= 0) initialIndex = byPrint;
  }

  return initialIndex;
}

/**
 * Assembles an ordered, observer-safe card collection for inspecting an in-play Pokémon entity:
 * current top form (including V-UNION sibling parts) -> lower evolution layers (Stage 1 -> Basic)
 * -> attached Pokémon Tools (by Current Role) -> attached Energies & other attachments (by Current Role).
 */
export function buildEntityZoomCollection(params: {
  entity: ProjectedEntityShape;
  owner: "self" | "opp";
  slot: number;
  catalog: BattleCatalog;
  toolsSuppressed: boolean;
  focusPrintId?: number | undefined;
  focusGroup?: CardZoomItemGroup | undefined;
}): CardZoomCollection | null {
  const { entity, owner, slot, catalog, toolsSuppressed, focusPrintId, focusGroup } = params;
  const items = [
    ...collectForms(entity, catalog),
    ...collectAttachments(entity, catalog, toolsSuppressed),
  ];
  const topCard = catalog[entity.print];
  if (items.length === 0) return null;

  const hud = buildHudFromProjectedEntity(catalog, entity, false, toolsSuppressed);
  const ownerLabel = owner === "self" ? "我方" : "对手";
  const slotLabel = slot === 0 ? "战斗场" : `备战 ${slot}`;
  const hpSegment = `HP ${hud.remainingHp}/${hud.maxHp}${hud.hpBonus ? ` (+${hud.hpBonus})` : ""}`;
  const retreatCost = entity.retreatCost ?? topCard?.retreat;
  const subtitleParts = [ownerLabel, slotLabel, hpSegment];
  if (retreatCost !== undefined) {
    subtitleParts.push(`撤退 ${retreatCost}`);
  }

  const initialIndex = resolveInitialIndex(items, focusGroup, focusPrintId);

  return {
    title: topCard?.name ?? items[0]!.card.name,
    subtitle: subtitleParts.join(" · "),
    items,
    initialIndex,
  };
}
