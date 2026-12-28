import { useDojoStore } from "../../services/dojoStore";

export function DeckCenterSubNav({ active }: { active: "decks" | "gallery" }) {
  const setRoute = useDojoStore((s) => s.setRoute);
  return (
    <div className="deck-subnav" role="tablist" aria-label="卡组中心导航">
      {(
        [
          { id: "decks", label: "我的卡组" },
          { id: "gallery", label: "卡牌图鉴" },
        ] as const
      ).map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          data-testid={`deck-subnav-${tab.id}`}
          className={active === tab.id ? "deck-subnav-tab is-active" : "deck-subnav-tab"}
          onClick={() => setRoute(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
