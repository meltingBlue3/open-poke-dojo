import { UiIcon } from "@open-poke-dojo/ui";
import type { PreMatchModel } from "./usePreMatchState";

const PREMATCH_STEPS = [
  { id: "rps", label: "猜拳定权" },
  { id: "order", label: "先后攻" },
  { id: "placement", label: "起手布阵" },
  { id: "bonus", label: "重抽补牌" },
] as const;

function resolveActiveStepIndex(model: PreMatchModel): number {
  const kind = model.prompt?.kind;
  if (kind === "rps") return 0;
  if (kind === "order") return 1;
  if (kind === "placement") return 2;
  if (kind === "bonus" || kind === "supplement") return 3;

  switch (model.view.window) {
    case "S0":
      return 0;
    case "S1":
      return 1;
    case "S5":
      return 3;
    default:
      return 2;
  }
}

export function PreMatchStepBar({ model }: { model: PreMatchModel }) {
  const activeIdx = resolveActiveStepIndex(model);

  return (
    <nav className="pm-stepper-wrap" aria-label="赛前准备阶段">
      <ol className="pm-stepper" data-testid="prematch-step-bar">
        {PREMATCH_STEPS.map((step, idx) => {
          const isDone = idx < activeIdx;
          const isActive = idx === activeIdx;
          return (
            <li key={step.id} className="pm-step-li">
              {idx > 0 && (
                <span
                  className={`pm-step-connector ${isDone ? "is-done" : ""}`.trim()}
                  aria-hidden="true"
                />
              )}
              <span
                className={`pm-step-item ${isActive ? "is-active" : ""} ${isDone ? "is-done" : ""}`.trim()}
                aria-current={isActive ? "step" : undefined}
              >
                <span className="pm-step-num" aria-hidden="true">
                  {isDone ? <UiIcon name="check" size={11} strokeWidth={2.8} /> : idx + 1}
                </span>
                <span>{step.label}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
