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
      className={isMobile ? "prof-cos-layout is-mobile" : "prof-cos-layout"}
    >
      <CosmeticsPreview model={model} />
      <div className="prof-cos-pickers">
        <CardBackPicker model={model} />
        <PlaymatPicker model={model} />
        <CoinPicker model={model} />
      </div>
    </section>
  );
}
