import type { CSSProperties } from "react";
import {
  CARD_BACK_OPTIONS,
  COIN_OPTIONS,
  CardBackSvg,
  CardFace,
  CoinSvg,
  UiIcon,
} from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";

export function CosmeticsPreview({ model }: { model: ProfileModel }) {
  const { isMobile, account, previewA, previewB, playmat } = model;
  const cardBackMeta = CARD_BACK_OPTIONS.find((item) => item.id === account.cosmetics.cardBackId);
  const coinMeta = COIN_OPTIONS.find((item) => item.id === account.cosmetics.coinId);
  const isDarkMat = playmat.id === "polar-starlight";

  return (
    <aside
      data-testid="cosmetics-mini-preview"
      data-preview-playmat={account.cosmetics.playmatId}
      data-preview-cardback={account.cosmetics.cardBackId}
      data-preview-coin={account.cosmetics.coinId}
      className={isMobile ? "prof-cos-preview is-mobile" : "prof-cos-preview"}
    >
      <div className="prof-cos-preview-hd">
        <span className="prof-cos-preview-title">
          <UiIcon name="palette" size={15} />
          实时迷你棋盘预览
        </span>
        <span className="pill pill-ok">全免费解锁</span>
      </div>

      <div
        className={isDarkMat ? "prof-mini-board is-dark" : "prof-mini-board"}
        style={
          {
            "--mat-opp": playmat.opponentGradient,
            "--mat-self": playmat.playerGradient,
            "--mat-divider": playmat.dividerColor,
            "--mat-text": playmat.textColor,
          } as CSSProperties
        }
      >
        <div className="prof-mini-half is-opp">
          <CardBackSvg backId={account.cosmetics.cardBackId} width={isMobile ? 38 : 44} />
          <div className="prof-mini-active">
            {previewA ? (
              <CardFace card={previewA} width={isMobile ? 50 : 58} density="micro" />
            ) : (
              <CardBackSvg backId={account.cosmetics.cardBackId} width={isMobile ? 50 : 58} />
            )}
          </div>
          <div className="prof-mini-coin">
            <CoinSvg coinId={account.cosmetics.coinId} size={isMobile ? 38 : 44} />
          </div>
        </div>

        <div className="prof-mini-seam" aria-hidden="true" />

        <div className="prof-mini-half is-self">
          <div className="prof-mini-prizes" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <CardBackSvg key={i} backId={account.cosmetics.cardBackId} width={15} />
            ))}
          </div>
          <div className="prof-mini-active">
            {previewB ? (
              <CardFace card={previewB} width={isMobile ? 54 : 64} density="micro" />
            ) : (
              <CardBackSvg backId={account.cosmetics.cardBackId} width={isMobile ? 54 : 64} />
            )}
          </div>
          <CardBackSvg backId={account.cosmetics.cardBackId} width={isMobile ? 38 : 44} />
        </div>
      </div>

      <div className="prof-cos-equipped">
        <div className="prof-cos-equipped-chip">
          <small>卡背</small>
          <b>{cardBackMeta?.name}</b>
        </div>
        <div className="prof-cos-equipped-chip">
          <small>桌布</small>
          <b>{playmat.name}</b>
        </div>
        <div className="prof-cos-equipped-chip">
          <small>硬币</small>
          <b>{coinMeta?.name}</b>
        </div>
      </div>

      <p className="prof-cos-note">选择后立即同步至赛前准备与实战棋盘。</p>
    </aside>
  );
}
