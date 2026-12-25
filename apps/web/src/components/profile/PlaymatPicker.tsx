import { PLAYMAT_OPTIONS } from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";

export function PlaymatPicker({ model }: { model: ProfileModel }) {
  const { isMobile, account, updateCosmetics } = model;
  return (
    <div
      style={{
        backgroundColor: "var(--surface)",
        borderRadius: 18,
        padding: 16,
        border: "1px solid var(--line)",
      }}
    >
      <div style={{ fontSize: 14, fontWeight: 900, marginBottom: 12 }}>对战桌布（4 款主题）</div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "repeat(2, 1fr)" : "repeat(4, 1fr)",
          gap: 10,
        }}
      >
        {PLAYMAT_OPTIONS.map((opt) => {
          const active = account.cosmetics.playmatId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              data-testid={`cosmetic-playmat-${opt.id}`}
              onClick={() => updateCosmetics({ playmatId: opt.id })}
              style={{
                border: active ? `2.5px solid ${opt.accentHex}` : "1px solid var(--line)",
                borderRadius: 14,
                padding: 10,
                backgroundColor: active ? "var(--surface2)" : "var(--surface)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <div
                style={{
                  height: 48,
                  borderRadius: 10,
                  overflow: "hidden",
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                <div style={{ flex: 1, background: opt.opponentGradient }} />
                <div style={{ flex: 1, background: opt.playerGradient }} />
              </div>
              <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--navy)" }}>
                {opt.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
