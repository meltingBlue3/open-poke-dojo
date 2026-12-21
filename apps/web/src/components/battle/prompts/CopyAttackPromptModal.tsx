import type { ReactNode, RefObject } from "react";
import type { Decision, PlayerPrompt } from "@open-poke-dojo/engine";
import { CardFace, EnergyIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { ProjectedEntityShape } from "../../../utils/battleHud";

export interface CopyAttackPromptModalProps {
  prompt: PlayerPrompt;
  oppMon: ProjectedEntityShape | null;
  oppCard?: CardPresentation | undefined;
  isMobile: boolean;
  dialogRef: RefObject<HTMLDivElement | null>;
  peekButton: ReactNode;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
  onSubmitDecision: (decision: Decision) => void;
}

export function CopyAttackPromptModal({
  prompt,
  oppMon,
  oppCard,
  isMobile,
  dialogRef,
  peekButton,
  onZoomCard,
  onSubmitDecision,
}: CopyAttackPromptModalProps) {
  const attackSlots = oppCard?.attacksSummary ?? [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="基因侵入 · 选择复制招式"
      data-testid="copy-attack-modal"
      className="prompt-scrim"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`prompt-card copy-attack-dialog ${isMobile ? "mobile" : ""}`.trim()}
      >
        <div className="prompt-modal-hd">
          <div>
            <h3 className="prompt-title">基因侵入 · 选择要借用的招式</h3>
            <div className="prompt-search-meta">
              免费借用对手战斗宝可梦的 1 个招式，无需支付原招式能量费用
            </div>
          </div>
          <div className="prompt-hd-actions">
            {peekButton}
            <span className="copy-free-pill">免费借用</span>
          </div>
        </div>

        <div className={`copy-attack-layout ${isMobile ? "mobile" : ""}`.trim()}>
          {oppCard && (
            <div className="copy-attack-card-col">
              <CardFace
                card={oppCard}
                width={isMobile ? 116 : 154}
                density="full"
                onClick={() => onZoomCard?.(oppCard)}
              />
              {oppMon && (
                <span className="copy-attack-hp">
                  {oppCard.name} · HP {oppMon.hp}/{oppMon.maxHp ?? oppCard.hp}
                </span>
              )}
            </div>
          )}

          <div className="copy-attack-list">
            {prompt.options.map((opt, idx) => {
              const atk = attackSlots.find((a) => a.id === String(opt));
              const name = atk?.name ?? `招式 ${idx + 1}`;
              const damage = atk?.damage ?? 0;
              const cost = atk?.cost ?? [];
              const text = atk?.text && atk.text !== name ? atk.text : "";

              return (
                <button
                  key={`${String(opt)}-${idx}`}
                  type="button"
                  data-testid={`copy-attack-${idx}`}
                  onClick={() => onSubmitDecision({ kind: "resolve", index: idx })}
                  className="copy-attack-option"
                >
                  <div className="copy-attack-opt-hd">
                    <div className="copy-attack-opt-title">
                      <span className="copy-attack-cost" title="原招式能量费用（免费借用）">
                        {cost.length === 0 ? (
                          <span className="copy-zero-cost">0费</span>
                        ) : (
                          cost.map((c, ci) => (
                            <EnergyIcon key={`${String(opt)}-e-${ci}`} code={c} size={15} />
                          ))
                        )}
                      </span>
                      <strong>{name}</strong>
                    </div>
                    <span className={`copy-attack-dmg ${damage > 0 ? "has" : ""}`.trim()}>
                      {damage > 0 ? damage : "—"}
                    </span>
                  </div>
                  {text && <p className="copy-attack-text">{text}</p>}
                  <div className="copy-attack-hint">免费借用此招式 · 点击立即发动</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
