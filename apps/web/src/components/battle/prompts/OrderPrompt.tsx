import type { Decision, PlayerPrompt } from "@open-poke-dojo/engine";
import { CardFace, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import styles from "./OrderPrompt.module.css";

interface Props {
  prompt: PlayerPrompt;
  options: number[];
  catalog: BattleCatalog;
  onMove: (index: number, delta: -1 | 1) => void;
  onZoom?: ((card: CardPresentation) => void) | undefined;
  onSubmit: (decision: Decision) => void;
}

export function OrderPrompt({ prompt, options, catalog, onMove, onZoom, onSubmit }: Props) {
  return (
    <div className="prompt-option-col">
      {options.map((option, i) => {
        const candidate = prompt.candidates?.[option];
        const card = candidate && catalog[candidate.print];
        return (
          <div key={option} className={card ? styles.row : "prompt-order-row"}>
            {card ? (
              <>
                <CardFace card={card} width={52} density="micro" onClick={() => onZoom?.(card)} />
                <div className={styles.name}>
                  <strong>
                    第 {i + 1} 位{i === 0 ? "（牌库最上方）" : ""}
                  </strong>
                  <span>{card.name}</span>
                  <button type="button" className={styles.zoom} onClick={() => onZoom?.(card)}>
                    放大概览
                  </button>
                </div>
              </>
            ) : (
              <span>
                第 {i + 1} 位 · 效果分支 #{option + 1}
              </span>
            )}
            <div className="prompt-order-btns">
              <button type="button" disabled={i === 0} onClick={() => onMove(i, -1)}>
                上移
              </button>
              <button
                type="button"
                disabled={i === options.length - 1}
                onClick={() => onMove(i, 1)}
              >
                下移
              </button>
            </div>
          </div>
        );
      })}
      <button
        type="button"
        disabled={options.length !== prompt.max}
        onClick={() => onSubmit({ kind: "choose_order", order: options })}
        className="prompt-primary-btn full"
      >
        确认{prompt.candidates ? "牌库" : "结算"}顺序
      </button>
    </div>
  );
}
