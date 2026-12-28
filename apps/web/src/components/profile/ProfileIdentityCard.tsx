import { useEffect, useRef, useState } from "react";
import { AVATAR_OPTIONS, CardBackSvg, CoinSvg, TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import { PracticeStats } from "../PracticeStats";
import type { ProfileModel } from "./useProfileState";
import { ProfileIdentityEditor } from "./ProfileIdentityEditor";

export function ProfileIdentityCard({ model }: { model: ProfileModel }) {
  const { account, showToast, history, setSubTab, decks } = model;
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const avatarMeta = AVATAR_OPTIONS.find((item) => item.id === account.avatar);
  const themeClass = account.avatar === "dark" ? "darkness" : account.avatar;

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(account.trainerId);
      showToast("已复制训练家编号");
    } catch {
      showToast(account.trainerId);
    }
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="prof-card-view">
      <section className={`prof-hero prof-hero-rich ${themeClass}`}>
        <div className="prof-hero-main">
          <div className="prof-hero-avatar-wrap">
            <TrainerAvatar attribute={account.avatar} size={54} activeTurn />
          </div>
          <div className="prof-id">
            <h2>{account.nickname}</h2>
            <div className="prof-id-row">
              <button
                type="button"
                className={copied ? "prof-id-copy is-copied" : "prof-id-copy"}
                onClick={() => void handleCopyId()}
              >
                <span>{account.trainerId}</span>
                <UiIcon name={copied ? "check" : "copy"} size={12} />
              </button>
              {avatarMeta && <span className="pill pill-dark">{avatarMeta.name}</span>}
              <span className="pill pill-dark">Open Poké Dojo</span>
            </div>
          </div>
        </div>

        <div className="prof-cos-mini">
          <CardBackSvg backId={account.cosmetics.cardBackId} width={32} />
          <CoinSvg coinId={account.cosmetics.coinId} size={38} />
          <button type="button" className="btn btn-y btn-sm" onClick={() => setSubTab("cosmetics")}>
            <UiIcon name="palette" size={13} />
            更换装扮
          </button>
        </div>
      </section>

      <div className="prof-grid">
        <section className="card-box">
          <div className="box-hd">
            <h3>练牌统计</h3>
            <button type="button" className="link-btn" onClick={() => setSubTab("history")}>
              所有战绩
            </button>
          </div>
          <PracticeStats history={history} decks={decks} />
        </section>
        <ProfileIdentityEditor model={model} />
      </div>
    </div>
  );
}
