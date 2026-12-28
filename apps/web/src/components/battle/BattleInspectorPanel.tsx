import type { Action, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { CardFace, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../utils/battleHud";
import {
  EmptyActiveFallback,
  FieldInspectorView,
  StadiumInspectorView,
} from "./BattleFieldInspectorView";
import { HandInspectorView } from "./BattleHandInspectorView";
import {
  asLiveEntity,
  getEntityAtSlot,
  type BattlePlayerView,
  type SelectedSubject,
} from "./logic/models";

export { BattleLogSection } from "./BattleLogSection";

export interface BattleInspectorPanelProps {
  isMobile: boolean;
  isSpectator: boolean;
  seat: SeatId;
  view: BattleViewEnvelope["view"];
  selfPlayer: BattlePlayerView;
  oppPlayer: BattlePlayerView;
  catalog: BattleCatalog;
  legalActions: readonly Action[];
  isMyTurn: boolean;
  selected: SelectedSubject;
  hoverPrint: number | null;
  validFieldTargets: Map<number, Action[]>;
  candyEvolveForSelected: boolean;
  multiCardTrainerActions: readonly Extract<Action, { kind: "trainer" }>[];
  onFireAction: (action: Action) => void;
  onOpenCostTray: (cardRef: string) => void;
  onZoomCard: (card: CardPresentation) => void;
}

export function BattleInspectorPanel({
  isMobile,
  isSpectator,
  seat,
  view,
  selfPlayer,
  oppPlayer,
  catalog,
  legalActions,
  isMyTurn,
  selected,
  hoverPrint,
  validFieldTargets,
  candyEvolveForSelected,
  multiCardTrainerActions,
  onFireAction,
  onOpenCostTray,
  onZoomCard,
}: BattleInspectorPanelProps) {
  const toolsSuppressed = Boolean(view.stadium?.toolsSuppressed);

  if (!selected && !isMobile && hoverPrint && catalog[hoverPrint]) {
    const hovered = catalog[hoverPrint]!;
    return (
      <div className="inspector-stack">
        <div className="inspector-card-wrap">
          <CardFace card={hovered} width={196} density="full" onClick={() => onZoomCard(hovered)} />
        </div>
      </div>
    );
  }

  if (!selected) {
    const activeEntity = asLiveEntity(selfPlayer.active);
    const activeCard = activeEntity ? catalog[activeEntity.print] : null;
    if (activeCard) {
      return (
        <FieldInspectorView
          card={activeCard}
          entity={activeEntity}
          owner="self"
          slot={0}
          catalog={catalog}
          isMobile={isMobile}
          toolsSuppressed={toolsSuppressed}
          onZoomCard={onZoomCard}
        />
      );
    }
    const oppActiveEntity = asLiveEntity(oppPlayer.active);
    const oppActiveCard = oppActiveEntity ? (catalog[oppActiveEntity.print] ?? null) : null;
    return (
      <EmptyActiveFallback
        isSpectator={isSpectator}
        oppActiveCard={oppActiveCard}
        oppActiveEntity={oppActiveEntity}
        catalog={catalog}
        isMobile={isMobile}
        toolsSuppressed={toolsSuppressed}
        onZoomCard={onZoomCard}
      />
    );
  }

  const card = catalog[selected.printId];
  if (!card) return null;

  if (selected.kind === "field") {
    const entity = getEntityAtSlot(
      selected.owner === "self" ? selfPlayer : oppPlayer,
      selected.slot,
    );
    return (
      <FieldInspectorView
        card={card}
        entity={entity}
        owner={selected.owner}
        slot={selected.slot}
        catalog={catalog}
        isMobile={isMobile}
        toolsSuppressed={toolsSuppressed}
        onZoomCard={onZoomCard}
      />
    );
  }

  if (selected.kind === "stadium") {
    return (
      <StadiumInspectorView
        card={card}
        isMobile={isMobile}
        toolsSuppressed={toolsSuppressed}
        onZoomCard={onZoomCard}
      />
    );
  }

  return (
    <HandInspectorView
      card={card}
      cardRef={selected.ref}
      isMobile={isMobile}
      isSpectator={isSpectator}
      seat={seat}
      view={view}
      selfPlayer={selfPlayer}
      legalActions={legalActions}
      isMyTurn={isMyTurn}
      validFieldTargets={validFieldTargets}
      candyEvolveForSelected={candyEvolveForSelected}
      multiCardTrainerActions={multiCardTrainerActions}
      onFireAction={onFireAction}
      onOpenCostTray={onOpenCostTray}
      onZoomCard={onZoomCard}
    />
  );
}
