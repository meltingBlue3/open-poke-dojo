import { CARD_BACK_OPTIONS, CardBackSvg } from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";

export function CardBackPicker({ model }: { model: ProfileModel }) {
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
      <div style={{ fontSize: 14, fontWeight: 900, marginBottom: 12 }}>卡背（4 款免费矢量）</div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "repeat(2, 1fr)" : "repeat(4, 1fr)",
          gap: 10,
        }}
      >
        {CARD_BACK_OPTIONS.map((opt) => {
          const active = account.cosmetics.cardBackId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              data-testid={`cosmetic-cardback-${opt.id}`}
              onClick={() => updateCosmetics({ cardBackId: opt.id })}
              style={{
                border: active ? `2.5px solid ${opt.accentHex}` : "1px solid var(--line)",
                borderRadius: 14,
                padding: 10,
                backgroundColor: active ? "var(--surface2)" : "var(--surface)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 8,
                cursor: "pointer",
              }}
            >
              <CardBackSvg backId={opt.id} width={60} />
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
