import { PracticeStats } from "../PracticeStats";
import { CardBackSvg, CoinSvg, TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";
import { ProfileIdentityEditor } from "./ProfileIdentityEditor";

export function ProfileIdentityCard({ model }: { model: ProfileModel }) {
  const { account, showToast, history, setSubTab, decks } = model;
  return (
    <>
      <section className={`prof-hero ${account.avatar === "dark" ? "darkness" : account.avatar}`}>
        <TrainerAvatar attribute={account.avatar} size={44} activeTurn />
        <div className="prof-id">
          <h2>{account.nickname}</h2>
          <div className="prof-id-row">
            <button
              className="pill pill-dark"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(account.trainerId);
                  showToast("已复制训练家编号");
                } catch {
                  showToast(account.trainerId);
                }
              }}
            >
              {account.trainerId}
              <UiIcon name="copy" size={12} />
            </button>
            <span className="pill pill-dark">Open Poké Dojo</span>
          </div>
        </div>
        <div className="prof-cos-mini">
          <CardBackSvg backId={account.cosmetics.cardBackId} width={30} />
          <CoinSvg coinId={account.cosmetics.coinId} size={36} />
          <button className="btn btn-y btn-sm" onClick={() => setSubTab("cosmetics")}>
            更换装扮
          </button>
        </div>
      </section>
      <div className="prof-grid">
        <section className="card-box">
          <div className="box-hd">
            <h3>练牌统计</h3>
            <button className="link-btn" onClick={() => setSubTab("history")}>
              所有战绩
            </button>
          </div>
          <PracticeStats history={history} decks={decks} />
        </section>
        <ProfileIdentityEditor model={model} />
      </div>
    </>
  );
}
