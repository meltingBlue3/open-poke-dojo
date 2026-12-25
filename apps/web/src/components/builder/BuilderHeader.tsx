import type { Format } from "@open-poke-dojo/cards/client";
import { catalog as activeCatalog, ensurePrintFaces } from "../../services/catalog";
import { useDojoStore } from "../../services/dojoStore";
import { formatLabel } from "../../utils/deckHelpers";
import { DeckCenterSubNav } from "../../screens/DecksScreen";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderHeader({ model }: { model: BuilderModel }) {
  const {
    ids,
    isMobile,
    updateDeck,
    showToast,
    deck,
    switchingFormat,
    setSwitchingFormat,
    setTestHandOpen,
    setTestSession,
  } = model;
  return (
    <header
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 10,
        marginBottom: 16,
      }}
    >
      <div>
        <div style={{ marginTop: 0 }}>
          <DeckCenterSubNav active="builder" />
        </div>
      </div>
      <input
        type="text"
        className="field-control field-control-strong"
        value={deck.name}
        onChange={(e) => updateDeck(deck.id, { name: e.target.value })}
        style={{
          width: isMobile ? "100%" : 220,
          flex: "1 1 140px",
          padding: "7px 10px",
        }}
      />
      <select
        className="field-control field-control-compact"
        value={deck.format}
        disabled={switchingFormat}
        onChange={async (e) => {
          const next = e.target.value as Format;
          setSwitchingFormat(true);
          try {
            const nextCards = await ensurePrintFaces(next, ids);
            // Edits may have completed while the requested profile was loading.
            const latest = useDojoStore.getState().decks.find((item) => item.id === deck.id);
            if (!latest || latest.format !== deck.format) return;
            if (latest.cards.some((entry) => !ids.includes(entry.printId))) {
              showToast("卡组已变更，请重新选择赛制。");
              return;
            }
            if (latest.cards.some((entry) => !nextCards[entry.printId])) {
              showToast("这套卡组包含目标赛制不可用卡牌，请先移除再切换赛制。");
              return;
            }
            setTestHandOpen(false);
            setTestSession(null);
            updateDeck(latest.id, { format: next });
          } catch {
            showToast("目标赛制目录加载失败，请重试。");
          } finally {
            setSwitchingFormat(false);
          }
        }}
        style={{ fontWeight: 700 }}
      >
        {!activeCatalog.formats.includes(deck.format) && (
          <option disabled value={deck.format}>
            {formatLabel(deck.format)}（已不可用）
          </option>
        )}
        {activeCatalog.formats.map((format) => (
          <option key={format} value={format}>
            {formatLabel(format)}
          </option>
        ))}
      </select>
      {switchingFormat && <span role="status">正在加载目标赛制…</span>}
    </header>
  );
}
