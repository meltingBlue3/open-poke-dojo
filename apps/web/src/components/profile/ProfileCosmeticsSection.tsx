import type { ProfileModel } from "./useProfileState";
import { CosmeticsPreview } from "./CosmeticsPreview";
import { CardBackPicker } from "./CardBackPicker";
import { PlaymatPicker } from "./PlaymatPicker";
import { CoinPicker } from "./CoinPicker";

export function ProfileCosmeticsSection({ model }: { model: ProfileModel }) {
  const { isMobile } = model;
  return (
    <section
      data-testid="cosmetics-workshop"
      style={{
        display: "grid",
        gridTemplateColumns: isMobile ? "1fr" : "340px 1fr",
        gap: 18,
        alignItems: "start",
      }}
    >
      {/* Live Mini-Board Preview */}
      <CosmeticsPreview model={model} />

      {/* 4x3 Cosmetics Selectors */}
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <CardBackPicker model={model} />

        <PlaymatPicker model={model} />

        <CoinPicker model={model} />
      </div>
    </section>
  );
}
