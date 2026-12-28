import { useState } from "react";
import { CardFace, TrainerAvatar, UiIcon, type UiIconName } from "@open-poke-dojo/ui";
import type { MatchMode } from "@open-poke-dojo/protocol";
import { useDojoStore } from "../services/dojoStore";
import { useDecksQuery, useFriendsQuery, useMatchHistoryQuery } from "../services/queries";
import { useIsMobile } from "../hooks/useViewport";
import {
  checkDeckLegality,
  deckPrintIds,
  formatShortLabel,
  getDeckBreakdown,
  modeLabel,
} from "../utils/deckHelpers";
import { isPublicFormat } from "../utils/deckBuilderUtils";
import { PracticeStats } from "../components/PracticeStats";
import { EmptyState } from "../components/EmptyState";
import { ImportDeckModal } from "../components/ImportDeckModal";
import { HomeDeckStage } from "../components/home/HomeDeckStage";
import { DeckSwitchModal } from "../components/home/DeckSwitchModal";
import { catalog, arePrintFacesLoaded } from "../services/catalog";

function summarizeOnlineFormats(): string {
  const pub = catalog.formats.filter((id) => isPublicFormat(id, catalog));
  if (pub.length === 0) return "实时自由切磋";
  if (pub.length <= 2) return pub.map((f) => formatShortLabel(f)).join(" / ");
  const historicCount = pub.filter(
    (id) => Boolean(catalog.formatMeta?.[id]?.eraId) || id.startsWith("era-"),
  ).length;
  if (historicCount > 0) {
    return `${formatShortLabel(pub[0]!)}与 ${historicCount} 个历史赛制`;
  }
  return `${formatShortLabel(pub[0]!)}与 ${pub.length - 1} 个赛制`;
}

export function HomeScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const openProfile = useDojoStore((s) => s.openProfile);
  const setRoute = useDojoStore((s) => s.setRoute);
  const openLobbyWithMode = useDojoStore((s) => s.openLobbyWithMode);
  const updateProfile = useDojoStore((s) => s.updateProfile);
  const startNewDeckDraft = useDojoStore((s) => s.startNewDeckDraft);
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

  const hero = (
    <HomeDeckStage
      activeDeck={activeDeck}
      breakdown={breakdown}
      activeDeckLegal={activeDeckLegal}
      deckCount={decks.length}
      cardBackId={account.cosmetics.cardBackId}
      onStartBattle={() => openLobbyWithMode("online_matchmaking")}
      onEditDeck={(deckId) => {
        setEditingDeckId(deckId);
        setRoute("builder");
      }}
      onCreateDeck={() => startNewDeckDraft()}
      onOpenImport={() => setImportOpen(true)}
      onOpenSwitchDeck={() => setDeckPickerOpen(true)}
      onZoomCard={setZoomCard}
    />
  );

  const quickModeItems: ReadonlyArray<{
    id: MatchMode;
    icon: UiIconName;
    sub: string;
    tone: string;
  }> = [
    { id: "online_matchmaking", icon: "wifi", sub: summarizeOnlineFormats(), tone: "m" },
    { id: "solo_mirror", icon: "swap", sub: "左手打右手", tone: "s" },
    { id: "ai_practice", icon: "bot", sub: "AI 陪练测展开", tone: "a" },
    { id: "friend_room", icon: "users", sub: "6 位房号约战", tone: "r" },
  ];

  const modes = (
    <div className="qmodes" data-testid="home-quick-modes">
      {quickModeItems.map((item) => (
        <button
          type="button"
          className="qtile"
          key={item.id}
          data-testid={`home-mode-${item.id}`}
          onClick={() => openLobbyWithMode(item.id)}
        >
          <span className={`qi ${item.tone}`}>
            <UiIcon name={item.icon} size={isMobile ? 18 : 20} />
          </span>
          <div className="qtile-copy">
            <b>{modeLabel(item.id)}</b>
            <span>{item.sub}</span>
          </div>
        </button>
      ))}
    </div>
  );

  const recent = (
    <section className="card-box">
      <div className="box-hd">
        <h3>近期练牌</h3>
        <button type="button" className="link-btn" onClick={() => openProfile("history")}>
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
              <button type="button" className="minfo" data-testid={`recent-${h.id}`}>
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
        <button type="button" className="link-btn" onClick={() => setRoute("decks")}>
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
        <button type="button" className="link-btn" onClick={() => setRoute("friends")}>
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
              type="button"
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

      <DeckSwitchModal
        open={deckPickerOpen}
        decks={decks}
        activeDeckId={activeDeck?.id}
        onSelect={(deckId) => updateProfile({ defaultDeckId: deckId })}
        onClose={() => setDeckPickerOpen(false)}
      />

      <ImportDeckModal open={importOpen} onClose={() => setImportOpen(false)} />
    </>
  );
}
