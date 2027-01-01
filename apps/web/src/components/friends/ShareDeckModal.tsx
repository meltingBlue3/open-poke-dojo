import { ATTRIBUTE_META, EnergyIcon, ModalDialog } from "@open-poke-dojo/ui";
import type { FriendItem, UserDeck } from "../../services/dojoStore";
import { formatLabel } from "../../utils/deckHelpers";
import { EmptyState } from "../EmptyState";

function attributeCodeFromAccent(accentHex: string): number {
  const normalized = accentHex.trim().toLowerCase();
  for (const meta of Object.values(ATTRIBUTE_META)) {
    if (meta.hex.toLowerCase() === normalized) return meta.code;
  }
  return 11;
}

export function ShareDeckModal({
  target,
  decks,
  onSelectDeck,
  onClose,
}: {
  target: FriendItem | null;
  decks: UserDeck[];
  onSelectDeck: (deck: UserDeck) => Promise<void>;
  onClose: () => void;
}) {
  if (!target) return null;

  return (
    <ModalDialog
      portal
      size="md"
      ariaLabel={`向 ${target.nickname} 分享卡组`}
      title={`向 ${target.nickname} 分享卡组`}
      subtitle="选择一套卡组发送给好友导入练习"
      closeLabel="关闭分享卡组弹窗"
      testId="share-deck-modal"
      onClose={onClose}
    >
      <div className="friends-share-list">
        {decks.length === 0 ? (
          <EmptyState
            compact
            icon="cards"
            title="暂无可分享的卡组"
            description="先创建或导入一套卡组，再分享给好友。"
          />
        ) : (
          decks.map((deck) => {
            const count = deck.cards.reduce((sum, entry) => sum + entry.count, 0);
            const attrCode = attributeCodeFromAccent(deck.accentHex);
            return (
              <button
                key={deck.id}
                type="button"
                className="friends-share-item"
                onClick={() => void onSelectDeck(deck)}
              >
                <span className="friends-share-main">
                  <EnergyIcon code={attrCode} size={22} />
                  <span className="friends-share-copy">
                    <b title={deck.name}>{deck.name}</b>
                    <small>{formatLabel(deck.format)}</small>
                  </span>
                </span>
                <span className={count === 60 ? "pill pill-ok" : "pill pill-warn"}>{count}/60</span>
              </button>
            );
          })
        )}
      </div>
    </ModalDialog>
  );
}
