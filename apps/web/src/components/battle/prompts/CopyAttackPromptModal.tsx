import type { ReactNode, RefObject } from "react";
import type { Decision, PlayerPrompt } from "@open-poke-dojo/engine";
import { CardFace, EnergyIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { ProjectedEntityShape } from "../../../utils/battleHud";

export interface CopyAttackPromptModalProps {
  prompt: PlayerPrompt;
  oppMon: ProjectedEntityShape | null;
  oppCard?: CardPresentation | undefined;
  ownBenchCards?: (CardPresentation | undefined)[];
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
  ownBenchCards,
  isMobile,
  dialogRef,
  peekButton,
  onZoomCard,
  onSubmitDecision,
}: CopyAttackPromptModalProps) {
  const ownBench = prompt.reason === "copy_bench_attack";
  const title = ownBench ? "选择己方备战宝可梦的招式" : "基因侵入 · 选择要借用的招式";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ownBench ? title : "基因侵入 · 选择复制招式"}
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
            <h3 className="prompt-title">{title}</h3>
            <div className="prompt-search-meta">
              {ownBench
                ? "借用符合条件的己方备战宝可梦的 1 个招式"
                : "免费借用对手战斗宝可梦的 1 个招式"}
              ，无需支付原招式能量费用
            </div>
          </div>
          <div className="prompt-hd-actions">
            {peekButton}
            <span className="copy-free-pill">免费借用</span>
          </div>
        </div>

        <div className={`copy-attack-layout ${isMobile ? "mobile" : ""}`.trim()}>
          {!ownBench && oppCard && (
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
              const [benchIndex, slot] = String(opt).split(":");
              const benchCard = ownBench ? ownBenchCards?.[Number(benchIndex)] : undefined;
              const sourceCard = ownBench ? benchCard : oppCard;
              const atk = sourceCard?.attacksSummary?.find(
                (a) => a.id === (ownBench ? slot : String(opt)),
              );
              const name = atk?.name ?? prompt.attackNames?.[idx] ?? `招式 ${idx + 1}`;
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
                  {ownBench && (
                    <div className="copy-attack-source">
                      {benchCard && <CardFace card={benchCard} width={56} density="compact" />}
                      <span>
                        备战 {Number(benchIndex) + 1} ·{" "}
                        {benchCard?.name ?? prompt.attackNames?.[idx]}
                      </span>
                    </div>
                  )}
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
