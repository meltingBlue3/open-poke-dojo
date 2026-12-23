import { useState } from "react";
import { CardBackSvg, TrainerAvatar, UiIcon, EnergyIcon, CardFace } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useDecksQuery, useFriendsQuery, useMatchHistoryQuery } from "../services/queries";
import { useIsMobile } from "../hooks/useViewport";
import {
  checkDeckLegality,
  deckPrintIds,
  formatLabel,
  formatShortLabel,
  getDeckBreakdown,
  modeLabel,
} from "../utils/deckHelpers";
import { ShowcaseFan, deckTheme } from "../components/ShowcaseFan";
import { PracticeStats } from "../components/PracticeStats";
import { EmptyState } from "../components/EmptyState";
import { ImportDeckModal } from "../components/ImportDeckModal";
import { catalog, arePrintFacesLoaded } from "../services/catalog";

export function HomeScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const openProfile = useDojoStore((s) => s.openProfile);
  const setRoute = useDojoStore((s) => s.setRoute);
  const openLobbyWithMode = useDojoStore((s) => s.openLobbyWithMode);
  const updateProfile = useDojoStore((s) => s.updateProfile);
  const createDeck = useDojoStore((s) => s.createDeck);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const setEditingDeckId = useDojoStore((s) => s.setEditingDeckId);
  const challengeFriend = useDojoStore((s) => s.challengeFriend);

  const { data: decks } = useDecksQuery();
  const { data: friends } = useFriendsQuery();
  const { data: history } = useMatchHistoryQuery();

  const [deckPickerOpen, setDeckPickerOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const activeDeck = decks.find((d) => d.id === account.defaultDeckId) ?? decks[0] ?? null;
  const breakdown = activeDeck ? getDeckBreakdown(activeDeck.cards, activeDeck.format) : null;
  const activeDeckLegal = Boolean(
    activeDeck && checkDeckLegality(activeDeck.cards, activeDeck.format).legal,
  );
  const hasLegalDeck = decks.some(
    (d) =>
      arePrintFacesLoaded(d.format, deckPrintIds(d.cards)) &&
      checkDeckLegality(d.cards, d.format).legal,
  );
  const hasUnloadedDeck = decks.some(
    (d) =>
      catalog.formats.includes(d.format) && !arePrintFacesLoaded(d.format, deckPrintIds(d.cards)),
  );
  const canChooseDeck = hasLegalDeck || hasUnloadedDeck;
  const onlineFriends = friends.filter((f) => f.status !== "offline");

  const totalMatches = history.length;
  const hero =
    activeDeck && breakdown ? (
      <section
        className={`deck-stage ${breakdown.coverCards.length > 0 ? deckTheme(breakdown.coverCards) : "empty-stage"}`}
      >
        <div className="ds-left">
          <div className="ds-tags">
            <EnergyIcon
              code={breakdown.total > 0 ? (breakdown.coverCards[0]?.attribute ?? 11) : 11}
              size={22}
            />
            <span className="pill pill-dark">{breakdown.total}/60</span>
            <span className="pill pill-dark">{formatShortLabel(activeDeck.format)}</span>
            {!activeDeckLegal && (
              <span className="pill pill-dark">{breakdown.total < 60 ? "草稿" : "需调整"}</span>
            )}
          </div>
          <h2 className="ds-name">{activeDeck.name}</h2>
          <div className="ds-acts">
            {activeDeckLegal ? (
              <>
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
              </>
            ) : (
              <>
                <button
                  className="btn btn-y"
                  data-testid="home-continue-builder-btn"
                  onClick={() => {
                    setEditingDeckId(activeDeck.id);
                    setRoute("builder");
                  }}
                >
                  继续构筑
                </button>
                <button
                  type="button"
                  className="ds-ghost"
                  data-testid="home-import-deck-btn"
                  onClick={() => setImportOpen(true)}
                >
                  导入代码
                </button>
              </>
            )}
            {decks.length > 1 && (
              <button
                className="ds-ghost"
                data-testid="home-switch-deck-btn"
                onClick={() => setDeckPickerOpen(true)}
              >
                切换
              </button>
            )}
          </div>
        </div>
        {breakdown.coverCards.length > 0 ? (
          <ShowcaseFan variant="ds" cards={breakdown.coverCards} onZoom={setZoomCard} />
        ) : (
          <div className="ds-fan-empty" aria-hidden="true">
            {(["c1", "c2", "c3"] as const).map((slot) => (
              <div key={slot} className={`ds-slot ${slot}`}>
                <CardBackSvg backId={account.cosmetics.cardBackId} width={118} />
              </div>
            ))}
          </div>
        )}
      </section>
    ) : (
      <section data-testid="home-empty-decks-card" className="deck-stage empty-stage">
        <div className="ds-left">
          <div className="ds-tags">
            <span className="pill pill-dark">0 套卡组</span>
            <span className="pill pill-dark">全卡免费构筑</span>
          </div>
          <h2 className="ds-name">构筑你的第一套卡组</h2>
          <p className="ds-empty-sub">从全卡池自由挑卡，或粘贴卡表或 OPD2 代码立即导入。</p>
          <div className="ds-acts">
            <button
              type="button"
              className="btn btn-y"
              data-testid="home-create-deck-btn"
              onClick={() => {
                createDeck("新建卡组", catalog.formats[0]!, []);
                setRoute("builder");
              }}
            >
              <UiIcon name="plus" size={15} />
              新建卡组
            </button>
            <button
              type="button"
              className="ds-ghost"
              data-testid="home-import-deck-btn"
              onClick={() => setImportOpen(true)}
            >
              <UiIcon name="import" size={15} />
              导入代码
            </button>
          </div>
        </div>
        <div className="ds-fan-empty" aria-hidden="true">
          {(["c1", "c2", "c3"] as const).map((slot) => (
            <div key={slot} className={`ds-slot ${slot}`}>
              <CardBackSvg backId={account.cosmetics.cardBackId} width={118} />
            </div>
          ))}
        </div>
      </section>
    );
  const modes = (
    <div className="qmodes">
      {(
        [
          [
            "online_matchmaking",
            "wifi",
            catalog.formats.map((f) => formatShortLabel(f)).join(" / "),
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
        {history.slice(0, isMobile ? 2 : 3).map((h) => {
          const isSoloMirror = h.mode === "solo_mirror";
          const badgeClass = isSoloMirror
            ? "s"
            : h.result === "win"
              ? "w"
              : h.result === "loss"
                ? "l"
                : "s";
          const badgeText = isSoloMirror
            ? h.winnerSeat === "draw" || h.result === "draw"
              ? "平"
              : h.winnerSeat === "B" || (!h.winnerSeat && h.result === "loss")
                ? "B胜"
                : "A胜"
            : h.result === "win"
              ? "胜"
              : h.result === "loss"
                ? "负"
                : "平";
          return (
            <div
              key={h.id}
              className="mrow"
              onClick={(e) => {
                if (!(e.target as Element).closest("[data-card-print-id]"))
                  openProfile("history", h);
              }}
            >
              <span className={`mres ${badgeClass}`}>{badgeText}</span>
              {h.keyCardPrintIds[0] && h.faces[h.keyCardPrintIds[0]] && (
                <CardFace
                  card={h.faces[h.keyCardPrintIds[0]]!}
                  width={30}
                  density="micro"
                  onClick={() => setZoomCard(h.faces[h.keyCardPrintIds[0]!]!)}
                />
              )}
              <button className="minfo" data-testid={"recent-" + h.id}>
                <b>{isSoloMirror ? `${h.myDeckName} vs ${h.opponentDeckName}` : h.opponentName}</b>
              </button>
              <span className="mscore">
                {h.prizeScore.A} : {h.prizeScore.B}
              </span>
              <span className="mtime">{h.dateLabel}</span>
            </div>
          );
        })}
        {!totalMatches && (
          <EmptyState
            compact
            icon={!canChooseDeck ? "cards" : "swords"}
            title="暂无练牌记录"
            description={
              decks.length === 0
                ? "创建或导入一套 60 张卡组后，即可开启练牌对局。"
                : !canChooseDeck
                  ? "补齐一套 60 张合法卡组后，即可开启练牌对局。"
                  : hasLegalDeck
                    ? "开一局双边试牌，实战测试起手与展开节奏。"
                    : "选择卡组及其赛制，验证后开启练习。"
            }
            actions={[
              decks.length === 0
                ? {
                    label: "去创建第一套卡组",
                    variant: "ghost",
                    testId: "home-recent-create-deck-btn",
                    onClick: () => setRoute("decks"),
                  }
                : !canChooseDeck && activeDeck
                  ? {
                      label: "继续构筑卡组",
                      variant: "ghost",
                      testId: "home-recent-continue-deck-btn",
                      onClick: () => {
                        setEditingDeckId(activeDeck.id);
                        setRoute("builder");
                      },
                    }
                  : {
                      label: "开始第一局练牌",
                      variant: "ghost",
                      testId: "home-recent-start-practice-btn",
                      onClick: () => openLobbyWithMode("solo_mirror"),
                    },
            ]}
          />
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
              disabled={!activeDeckLegal}
              onClick={() => {
                if (activeDeck && activeDeckLegal) {
                  void challengeFriend(f, activeDeck.id, activeDeck.format);
                }
              }}
            >
              约战
            </button>
          </div>
        ))}
        {!onlineFriends.length && (
          <EmptyState
            compact
            icon="friends"
            title="暂无在线好友"
            description="输入训练家编号添加道馆好友，随时约战切磋。"
            actions={[
              {
                label: "添加好友",
                variant: "ghost",
                testId: "home-add-friend-btn",
                onClick: () => setRoute("friends"),
              },
            ]}
          />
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
      <ImportDeckModal open={importOpen} onClose={() => setImportOpen(false)} />
    </>
  );
}
