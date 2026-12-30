import { isCardPrintId } from "@open-poke-dojo/cards/print-id";
import { useCallback, type MouseEvent } from "react";
import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { BattleSession } from "../../../services/battleSession";
import type { useBattleInteraction } from "../../../hooks/useBattleInteraction";
import { getEntityAtSlot } from "../logic/models";
import { buildEntityZoomCollection } from "../logic/zoom";

export function useInspectFieldEntity(
  env: BattleViewEnvelope | null,
  seat: SeatId,
  { catalog, setZoomCollection, setZoomCard }: BattleSession,
) {
  const handleInspectFieldEntity = useCallback(
    (owner: "self" | "opp", slot: number, focusPrintId?: string, isToolPeek?: boolean) => {
      if (!env) return;
      const targetSeat: SeatId = owner === "self" ? seat : seat === "A" ? "B" : "A";
      const entity = getEntityAtSlot(env.view.players[targetSeat], slot);
      if (entity) {
        const collection = buildEntityZoomCollection({
          entity,
          owner,
          slot,
          catalog,
          toolsSuppressed: Boolean(env.view.stadium?.toolsSuppressed),
          focusPrintId,
          focusGroup: isToolPeek ? "tool" : undefined,
        });
        if (collection) {
          if (setZoomCollection) {
            setZoomCollection(collection);
          } else {
            const initialCard =
              collection.items[collection.initialIndex ?? 0]?.card ?? collection.items[0]?.card;
            if (initialCard) setZoomCard(initialCard);
          }
          return;
        }
      }
      if (focusPrintId !== undefined && catalog[focusPrintId]) {
        setZoomCard(catalog[focusPrintId]!);
      }
    },
    [env, seat, catalog, setZoomCollection, setZoomCard],
  );
  return handleInspectFieldEntity;
}

export function createBattleContextMenu(
  ui: ReturnType<typeof useBattleInteraction>,
  catalog: BattleSession["catalog"],
  setZoomCard: BattleSession["setZoomCard"],
  handleInspectFieldEntity: ReturnType<typeof useInspectFieldEntity>,
) {
  return (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const fieldEl = target.closest<HTMLElement>("[data-board-owner][data-board-slot]");
    if (fieldEl) {
      const rawOwner = fieldEl.dataset.boardOwner;
      const rawSlot = fieldEl.dataset.boardSlot;
      const owner = rawOwner === "self" || rawOwner === "opp" ? rawOwner : null;
      const slot = rawSlot !== undefined && rawSlot !== "" ? Number(rawSlot) : Number.NaN;
      if (owner && Number.isSafeInteger(slot)) {
        e.preventDefault();
        ui.gesture.cancel();
        const cardEl = target.closest<HTMLElement>("[data-card-print-id]");
        const clickedPrintId = cardEl ? cardEl.dataset.cardPrintId : undefined;
        const isToolPeek = Boolean(target.closest(".tool-peek"));
        handleInspectFieldEntity(
          owner,
          slot,
          clickedPrintId !== undefined && isCardPrintId(clickedPrintId)
            ? clickedPrintId
            : undefined,
          isToolPeek,
        );
        return;
      }
    }
    const el = target.closest<HTMLElement>("[data-card-print-id]");
    if (!el) return;
    e.preventDefault();
    ui.gesture.cancel();
    const card = catalog[el.dataset.cardPrintId ?? ""];
    if (card) setZoomCard(card);
  };
}
