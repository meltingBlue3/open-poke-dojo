import type { CSSProperties } from "react";
import { PLAYMAT_OPTIONS, UiIcon } from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";

export function PlaymatPicker({ model }: { model: ProfileModel }) {
  const { isMobile, account, updateCosmetics } = model;
  return (
    <section className="card-box prof-cos-card">
      <div className="prof-cos-card-hd">
        <h3>对战桌布</h3>
        <span>4 款场地主题</span>
      </div>
      <div className={isMobile ? "prof-cos-grid is-mobile" : "prof-cos-grid"}>
        {PLAYMAT_OPTIONS.map((opt) => {
          const active = account.cosmetics.playmatId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              data-testid={`cosmetic-playmat-${opt.id}`}
              className={active ? "prof-cos-opt is-active is-mat" : "prof-cos-opt is-mat"}
              style={
                {
                  "--cos-accent": opt.accentHex,
                  "--mat-opp": opt.opponentGradient,
                  "--mat-self": opt.playerGradient,
                  "--mat-divider": opt.dividerColor,
                } as CSSProperties
              }
              onClick={() => updateCosmetics({ playmatId: opt.id })}
            >
              {active && (
                <span className="prof-cos-check" aria-hidden="true">
                  <UiIcon name="check" size={11} />
                </span>
              )}
              <div className="prof-cos-mat-swatch" aria-hidden="true">
                <div className="prof-cos-mat-opp" />
                <div className="prof-cos-mat-seam" />
                <div className="prof-cos-mat-self" />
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
