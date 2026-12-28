import type { CSSProperties } from "react";
import { COIN_OPTIONS, CoinSvg, UiIcon } from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";

export function CoinPicker({ model }: { model: ProfileModel }) {
  const { isMobile, account, updateCosmetics } = model;
  return (
    <section className="card-box prof-cos-card">
      <div className="prof-cos-card-hd">
        <h3>硬币</h3>
        <span>4 款 3D 矢量硬币</span>
      </div>
      <div className={isMobile ? "prof-cos-grid is-mobile" : "prof-cos-grid"}>
        {COIN_OPTIONS.map((opt) => {
          const active = account.cosmetics.coinId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              data-testid={`cosmetic-coin-${opt.id}`}
              className={active ? "prof-cos-opt is-active" : "prof-cos-opt"}
              style={{ "--cos-accent": opt.accentHex } as CSSProperties}
              onClick={() => updateCosmetics({ coinId: opt.id })}
            >
              {active && (
                <span className="prof-cos-check" aria-hidden="true">
                  <UiIcon name="check" size={11} />
                </span>
              )}
              <div className="prof-cos-art">
                <CoinSvg coinId={opt.id} size={54} />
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
