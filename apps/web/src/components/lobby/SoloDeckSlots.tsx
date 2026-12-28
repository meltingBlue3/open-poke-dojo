import type { SelectedPairModel } from "./useLobbyState";

export function SoloDeckSlots({ model }: { model: SelectedPairModel }) {
  const { soloPreviewSlot, setSoloPreviewSlot, deckA, deckB } = model;
  return (
    <div className="lobby-two-col">
      {(["A", "B"] as const).map((slot) => {
        const slotDeck = slot === "A" ? deckA : deckB;
        const active = soloPreviewSlot === slot;
        return (
          <button
            key={slot}
            type="button"
            data-testid={`solo-focus-${slot}`}
            aria-pressed={active}
            className={`lobby-slot-btn ${active ? "is-active" : ""}`}
            onClick={() => setSoloPreviewSlot(slot)}
          >
            <div className="lobby-slot-label">{slot === "A" ? "我方 A" : "对手 B"}</div>
            <div className="lobby-slot-deck">{slotDeck.name}</div>
          </button>
        );
      })}
    </div>
  );
}
