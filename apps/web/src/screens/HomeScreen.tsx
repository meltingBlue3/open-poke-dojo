import { useState } from "react";
import { TrainerAvatar, UiIcon, EnergyIcon, CardFace } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useDecksQuery, useFriendsQuery, useMatchHistoryQuery } from "../services/queries";
import { useIsMobile } from "../hooks/useViewport";
import { formatLabel, getDeckBreakdown, modeLabel } from "../utils/deckHelpers";
import { ShowcaseFan, deckTheme } from "../components/ShowcaseFan";
import { PracticeStats } from "../components/PracticeStats";
import { CARD_CATALOG, catalog, PRESET_DECKS } from "../services/catalog";

export function HomeScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const openProfile = useDojoStore((s) => s.openProfile);
  const setRoute = useDojoStore((s) => s.setRoute);
  const openLobbyWithMode = useDojoStore((s) => s.openLobbyWithMode);
  const updateProfile = useDojoStore((s) => s.updateProfile);
  const restoreStarterDecks = useDojoStore((s) => s.restoreStarterDecks);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const setEditingDeckId = useDojoStore((s) => s.setEditingDeckId);
  const challengeFriend = useDojoStore((s) => s.challengeFriend);

  const { data: decks } = useDecksQuery();
  const { data: friends } = useFriendsQuery();
  const { data: history } = useMatchHistoryQuery();

  const [deckPickerOpen, setDeckPickerOpen] = useState(false);

  const activeDeck = decks.find((d) => d.id === account.defaultDeckId) ?? decks[0] ?? null;
  const breakdown = activeDeck ? getDeckBreakdown(activeDeck.cards) : null;
  const onlineFriends = friends.filter((f) => f.status !== "offline");

  const totalMatches = history.length;
  const hero =
    activeDeck && breakdown ? (
      <section className={`deck-stage ${deckTheme(breakdown.coverCards)}`}>
        <div className="ds-left">
          <div className="ds-tags">
            <EnergyIcon code={breakdown.coverCards[0]?.attribute ?? 11} size={22} />
            <span className="pill pill-dark">{breakdown.total}/60</span>
            <span className="pill pill-dark">
              {activeDeck.format === "standard" ? "标准" : "开放"}
            </span>
          </div>
          <h2 className="ds-name">{activeDeck.name}</h2>
          <div className="ds-acts">
            <button
              className="btn btn-y"
              data-testid="home-goto-play-btn"
              onClick={() => openLobbyWithMode("online_matchmaking")}
            >
              开始对战
            </button>
            <button
              className="ds-ghost"
              onClick={() => {
                setEditingDeckId(activeDeck.id);
                setRoute("builder");
              }}
            >
              编辑卡组
            </button>
            <button
              className="ds-ghost"
              data-testid="home-switch-deck-btn"
              onClick={() => setDeckPickerOpen(true)}
            >
              切换
            </button>
          </div>
        </div>
        <ShowcaseFan variant="ds" cards={breakdown.coverCards} onZoom={setZoomCard} />
      </section>
    ) : (
      <section data-testid="home-empty-decks-card" className="card-box">
        {PRESET_DECKS.length > 0 && (
          <button className="btn btn-y" onClick={restoreStarterDecks}>
            恢复预组
          </button>
        )}
        <button className="btn btn-line" onClick={() => setRoute("decks")}>
          我的卡组
        </button>
      </section>
    );
  const modes = (
    <div className="qmodes">
      {(
        [
          [
            "online_matchmaking",
            "wifi",
            catalog.formats.map((f) => formatLabel(f).replace("赛制", "")).join(" / "),
            "m",
          ],
          ["solo_mirror", "swap", "左手打右手", "s"],
          ["friend_room", "users", "房号切磋", "r"],
        ] as const
      ).map(([id, icon, label, tone]) => (
        <button
          className="qtile"
          key={id}
          data-testid={`home-mode-${id}`}
          onClick={() => openLobbyWithMode(id)}
        >
          <span className={`qi ${tone}`}>
            <UiIcon name={icon} size={20} />
          </span>
          <div>
            <b>{modeLabel(id)}</b>
            <span>{label}</span>
          </div>
        </button>
      ))}
    </div>
  );
  const recent = (
    <section className="card-box">
      <div className="box-hd">
        <h3>近期练牌</h3>
        <button className="link-btn" onClick={() => openProfile("history")}>
          全部战绩
        </button>
      </div>
      <div className="match-list">
        {history.slice(0, isMobile ? 2 : 3).map((h) => (
          <div
            key={h.id}
            className="mrow"
            onClick={(e) => {
              if (!(e.target as Element).closest("[data-card-print-id]")) openProfile("history", h);
            }}
          >
            <span className={`mres ${h.result === "win" ? "w" : h.result === "loss" ? "l" : "s"}`}>
              {h.result === "win" ? "胜" : h.result === "loss" ? "负" : "平"}
            </span>
            {h.keyCardPrintIds[0] && CARD_CATALOG[h.keyCardPrintIds[0]] && (
              <CardFace
                card={CARD_CATALOG[h.keyCardPrintIds[0]]!}
                width={30}
                density="micro"
                onClick={() => setZoomCard(CARD_CATALOG[h.keyCardPrintIds[0]!]!)}
              />
            )}
            <button className="minfo" data-testid={"recent-" + h.id}>
              <b>{h.opponentName}</b>
            </button>
            <span className="mscore">
              {h.prizeScore.A} : {h.prizeScore.B}
            </span>
            <span className="mtime">{h.dateLabel}</span>
          </div>
        ))}
        {!totalMatches && (
          <button className="btn btn-ghost btn-sm" onClick={() => openLobbyWithMode("solo_mirror")}>
            开始第一局练牌
          </button>
        )}
      </div>
    </section>
  );
  const stats = (
    <section data-testid="dojo-practice-stats" className="card-box">
      <div className="box-hd">
        <h3>练牌统计</h3>
        <button className="link-btn" onClick={() => setRoute("decks")}>
          卡组 {decks.length}
        </button>
      </div>
      <PracticeStats history={history} decks={decks} />
      <button
        className="btn btn-ghost btn-sm"
        style={{ marginTop: 12 }}
        data-testid="home-mode-ai_practice"
        onClick={() => openLobbyWithMode("ai_practice")}
      >
        <UiIcon name="bot" />
        AI 练习
      </button>
    </section>
  );
  const social = (
    <section className="card-box">
      <div className="box-hd">
        <h3>在线好友</h3>
        <button className="link-btn" onClick={() => setRoute("friends")}>
          全部 {friends.length}
        </button>
      </div>
      <div className="fr-list">
        {onlineFriends.slice(0, 3).map((f) => (
          <div className="fr-row" key={f.trainerId}>
            <TrainerAvatar attribute={f.avatar} size={32} />
            <div className="fr-name">
              <b>{f.nickname}</b>
              <span className={f.status === "online" ? "on" : "busy"}>
                {f.status === "in_match" ? "切磋进行中" : f.favoriteDeckName}
              </span>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              disabled={!activeDeck}
              onClick={() => {
                if (activeDeck) void challengeFriend(f, activeDeck.id, activeDeck.format);
              }}
            >
              约战
            </button>
          </div>
        ))}
        {!onlineFriends.length && (
          <button className="link-btn" onClick={() => setRoute("friends")}>
            添加好友
          </button>
        )}
      </div>
    </section>
  );
  return (
    <>
      {isMobile ? (
        <>
          {hero}
          {modes}
          {stats}
          {social}
          {recent}
        </>
      ) : (
        <div className="home-grid">
          <div className="home-left">
            {hero}
            {modes}
            {recent}
          </div>
          <div className="home-right">
            {stats}
            {social}
          </div>
        </div>
      )}
      {/* Quick Deck Switch Modal */}
      {deckPickerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setDeckPickerOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15,25,45,0.52)",
            backdropFilter: "blur(6px)",
            zIndex: 70,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(94vw, 500px)",
              backgroundColor: "var(--surface)",
              borderRadius: 20,
              padding: 20,
              maxHeight: "80vh",
              overflowY: "auto",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 14,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>切换主力出战卡组</h3>
              <button
                type="button"
                onClick={() => setDeckPickerOpen(false)}
                style={{
                  border: "none",
                  background: "none",
                  cursor: "pointer",
                  color: "var(--ink2)",
                }}
              >
                <UiIcon name="close" size={18} />
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {decks.map((d) => {
                const selected = activeDeck?.id === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      updateProfile({ defaultDeckId: d.id });
                      setDeckPickerOpen(false);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "11px 14px",
                      borderRadius: 12,
                      border: selected ? `2px solid ${d.accentHex}` : "1px solid var(--line)",
                      backgroundColor: selected ? "var(--surface2)" : "var(--surface)",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "var(--navy)" }}>
                        {d.name}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--ink2)" }}>
                        {formatLabel(d.format)}
                      </div>
                    </div>
                    {selected && <UiIcon name="check" size={18} color="var(--mint-d)" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
