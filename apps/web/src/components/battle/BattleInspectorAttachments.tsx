import { CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog, ProjectedEntityShape } from "../../utils/battleHud";

interface ToolEntry {
  idx: number;
  printId: number;
  card: CardPresentation;
}

interface EnergyEntry {
  idx: number;
  printId: number;
  card: CardPresentation;
  units: number;
}

interface FormEntry {
  key: string;
  printId: number;
  card: CardPresentation;
  isTop: boolean;
}

function partitionEntityAttachments(entity: ProjectedEntityShape, catalog: BattleCatalog) {
  const tools: ToolEntry[] = [];
  const energies: EnergyEntry[] = [];

  entity.attachments.forEach((printId, idx) => {
    const card = catalog[printId];
    if (!card) return;
    if (entity.roles[idx] === "pokemon_tool") {
      tools.push({ idx, printId, card });
    } else {
      const units = entity.attachmentEnergyUnits?.[idx] ?? 1;
      energies.push({ idx, printId, card, units });
    }
  });

  const forms: FormEntry[] = entity.forms
    .flatMap((layer, layerIdx) =>
      layer.map((printId, cardIdx) => ({
        key: `${layerIdx}-${cardIdx}-${printId}`,
        printId,
        card: catalog[printId],
        isTop: layerIdx === entity.forms.length - 1,
      })),
    )
    .filter((item): item is FormEntry => Boolean(item.card));

  return { tools, energies, forms };
}

function ToolAttachmentsGroup({
  tools,
  toolsSuppressed,
  onZoomCard,
}: {
  tools: ToolEntry[];
  toolsSuppressed: boolean;
  onZoomCard: (card: CardPresentation) => void;
}) {
  return (
    <div className="inspector-att-group">
      <div className="inspector-att-label">
        <span>宝可梦道具 ({tools.length})</span>
        {toolsSuppressed && <em className="att-suppressed-tag">已被竞技场失效</em>}
      </div>
      <div className="inspector-thumb-row">
        {tools.map(({ idx, card }) => (
          <button
            key={`tool-${idx}`}
            type="button"
            className="inspector-thumb-card"
            data-testid={`inspector-tool-${card.printId}`}
            onClick={() => onZoomCard(card)}
          >
            <CardFace card={card} width={48} density="micro" dimmed={toolsSuppressed} />
            <span>{card.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function EnergyAttachmentsGroup({
  energies,
  totalUnits,
  onZoomCard,
}: {
  energies: EnergyEntry[];
  totalUnits: number;
  onZoomCard: (card: CardPresentation) => void;
}) {
  return (
    <div className="inspector-att-group">
      <div className="inspector-att-label">
        <span>
          已附着能量（{energies.length} 张 · 共提供 {totalUnits} 能量）
        </span>
      </div>
      <div className="inspector-thumb-row">
        {energies.map(({ idx, card, units }) => (
          <button
            key={`energy-${idx}`}
            type="button"
            className="inspector-thumb-card"
            data-testid={`inspector-energy-${card.printId}`}
            title={`${card.name}（1 张 · 提供 ${units} 能量）`}
            onClick={() => onZoomCard(card)}
          >
            <div className="inspector-thumb-wrap">
              <CardFace card={card} width={48} density="micro" />
              <span
                className="inspector-unit-pill"
                data-testid={`inspector-energy-units-${card.printId}`}
              >
                {units}能
              </span>
            </div>
            <span>{card.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function EvolutionChainGroup({
  layerCount,
  forms,
  onZoomCard,
}: {
  layerCount: number;
  forms: FormEntry[];
  onZoomCard: (card: CardPresentation) => void;
}) {
  return (
    <div className="inspector-att-group">
      <div className="inspector-att-label">
        <UiIcon name="layers" size={12} />
        <span>进化层（{layerCount} 层）</span>
      </div>
      <div className="inspector-evo-chain">
        {forms.map((item, i) => (
          <div key={item.key} className="inspector-evo-step">
            {i > 0 && <UiIcon name="chevron-right" size={12} color="var(--ink3)" />}
            <button
              type="button"
              className={`inspector-thumb-card compact ${item.isTop ? "top" : ""}`}
              data-testid={`inspector-form-${item.printId}`}
              onClick={() => onZoomCard(item.card)}
            >
              <CardFace card={item.card} width={42} density="micro" />
              <span>{item.card.name}</span>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function EntityAttachmentsList({
  entity,
  catalog,
  toolsSuppressed,
  onZoomCard,
}: {
  entity: ProjectedEntityShape;
  catalog: BattleCatalog;
  toolsSuppressed: boolean;
  onZoomCard: (card: CardPresentation) => void;
}) {
  const { tools, energies, forms } = partitionEntityAttachments(entity, catalog);
  if (tools.length === 0 && energies.length === 0 && entity.forms.length <= 1) return null;

  return (
    <div className="inspector-attachments" data-testid="inspector-attachments">
      {tools.length > 0 && (
        <ToolAttachmentsGroup
          tools={tools}
          toolsSuppressed={toolsSuppressed}
          onZoomCard={onZoomCard}
        />
      )}
      {energies.length > 0 && (
        <EnergyAttachmentsGroup
          energies={energies}
          totalUnits={entity.energyUnits.length}
          onZoomCard={onZoomCard}
        />
      )}
      {entity.forms.length > 1 && (
        <EvolutionChainGroup
          layerCount={entity.forms.length}
          forms={forms}
          onZoomCard={onZoomCard}
        />
      )}
    </div>
  );
}
