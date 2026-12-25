import { CardBackSvg, CardFace, CoinSvg } from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";

export function CosmeticsPreview({ model }: { model: ProfileModel }) {
  const { isMobile, account, previewA, previewB, playmat } = model;
  return (
    <div
      data-testid="cosmetics-mini-preview"
      data-preview-playmat={account.cosmetics.playmatId}
      data-preview-cardback={account.cosmetics.cardBackId}
      data-preview-coin={account.cosmetics.coinId}
      style={{
        backgroundColor: "var(--surface)",
        borderRadius: 20,
        padding: 16,
        border: "1px solid var(--line)",
        position: isMobile ? "static" : "sticky",
        top: 20,
      }}
    >
      <div style={{ fontSize: 13.5, fontWeight: 900, marginBottom: 10 }}>实时迷你棋盘预览</div>
      <div
        style={{
          borderRadius: 16,
          overflow: "hidden",
          border: "1px solid var(--line)",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            background: playmat.opponentGradient,
            padding: 14,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <CardBackSvg backId={account.cosmetics.cardBackId} width={44} />
          {previewA ? (
            <CardFace card={previewA} width={56} density="micro" />
          ) : (
            <CardBackSvg backId={account.cosmetics.cardBackId} width={56} />
          )}
          <CoinSvg coinId={account.cosmetics.coinId} size={42} />
        </div>
        <div style={{ height: 2, backgroundColor: playmat.dividerColor }} />
        <div
          style={{
            background: playmat.playerGradient,
            padding: 14,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 16px)", gap: 2 }}>
            {Array.from({ length: 6 }).map((_, i) => (
              <CardBackSvg key={i} backId={account.cosmetics.cardBackId} width={16} />
            ))}
          </div>
          {previewB ? (
            <CardFace card={previewB} width={62} density="micro" />
          ) : (
            <CardBackSvg backId={account.cosmetics.cardBackId} width={62} />
          )}
          <CardBackSvg backId={account.cosmetics.cardBackId} width={44} />
        </div>
      </div>
      <div style={{ marginTop: 10, fontSize: 12, color: "var(--ink2)", fontWeight: 600 }}>
        全部装扮免费解锁，选择后立即同步至赛前准备与实战棋盘。
      </div>
    </div>
  );
}
