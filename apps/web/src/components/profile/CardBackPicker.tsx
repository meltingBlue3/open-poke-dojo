import type { CSSProperties } from "react";
import { CARD_BACK_OPTIONS, CardBackSvg, UiIcon } from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";

export function CardBackPicker({ model }: { model: ProfileModel }) {
  const { isMobile, account, updateCosmetics } = model;
  return (
    <section className="card-box prof-cos-card">
      <div className="prof-cos-card-hd">
        <h3>卡背</h3>
        <span>4 款纯矢量免费卡背</span>
      </div>
      <div className={isMobile ? "prof-cos-grid is-mobile" : "prof-cos-grid"}>
        {CARD_BACK_OPTIONS.map((opt) => {
          const active = account.cosmetics.cardBackId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              data-testid={`cosmetic-cardback-${opt.id}`}
              className={active ? "prof-cos-opt is-active" : "prof-cos-opt"}
              style={{ "--cos-accent": opt.accentHex } as CSSProperties}
              onClick={() => updateCosmetics({ cardBackId: opt.id })}
            >
              {active && (
                <span className="prof-cos-check" aria-hidden="true">
                  <UiIcon name="check" size={11} />
                </span>
              )}
              <div className="prof-cos-art">
                <CardBackSvg backId={opt.id} width={60} />
              </div>
              <b className="prof-cos-name">{opt.name}</b>
              <small className="prof-cos-sub">{opt.subtitle}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}
