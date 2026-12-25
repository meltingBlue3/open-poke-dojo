import type { SelectedPairModel } from "./useLobbyState";

export function SoloDeckSlots({ model }: { model: SelectedPairModel }) {
  const { soloPreviewSlot, setSoloPreviewSlot, deckA, deckB } = model;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
      {(["A", "B"] as const).map((slot) => {
        const slotDeck = slot === "A" ? deckA : deckB;
        const active = soloPreviewSlot === slot;
        return (
          <button
            key={slot}
            type="button"
            data-testid={`solo-focus-${slot}`}
            aria-pressed={active}
            onClick={() => setSoloPreviewSlot(slot)}
            style={{
              textAlign: "left",
              border: active ? "2px solid var(--blue)" : "1px solid var(--line)",
              borderRadius: 10,
              padding: "8px 10px",
              backgroundColor: "var(--surface)",
              cursor: "pointer",
            }}
          >
            <div
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: active ? "var(--blue)" : "var(--ink2)",
              }}
            >
              {slot === "A" ? "我方 A" : "对手 B"}
            </div>
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 800,
                marginTop: 2,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {slotDeck.name}
            </div>
          </button>
        );
      })}
    </div>
  );
}
