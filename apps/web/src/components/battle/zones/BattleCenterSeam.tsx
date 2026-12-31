import playmatStyles from "../fx/playmat.module.css";
import type { CSSProperties, ReactNode } from "react";
import type { Action } from "@open-poke-dojo/engine";
import { CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import { describeActionKind } from "../battleTypes";

type CenterSeamProps = {
  isMobile: boolean;
  isSpectator: boolean;
  mobileGuideBanner: ReactNode;
  dividerColor?: string | undefined;
  stadiumCard: CardPresentation | undefined;
  toolsSuppressed: boolean;
  useStadium: Action | undefined;
  turnBadge: ReactNode;
  sweepKey?: string;
  passAction: Action | null;
  onSelectStadium: (card: CardPresentation) => void;
  onFireAction: (action: Action) => void;
};

function StadiumArea(props: CenterSeamProps) {
  const {
    isMobile,
    isSpectator,
    stadiumCard,
    toolsSuppressed,
    useStadium,
    turnBadge,
    onSelectStadium,
    onFireAction,
  } = props;
  return (
    <>
      {stadiumCard ? (
        <div className="table-stadium">
          <button
            type="button"
            className={`table-stadium-card ${useStadium ? "can-abi" : ""}`.trim()}
            aria-label={`查看竞技场 · ${stadiumCard.name}`}
            title={stadiumCard.name}
            onClick={() => onSelectStadium(stadiumCard)}
          >
            {isMobile ? (
              <>
                {useStadium && <UiIcon name="sparkles" size={11} />}
                <span className="table-stadium-name">{stadiumCard.name}</span>
              </>
            ) : (
              <>
                <CardFace card={stadiumCard} width={62} density="micro" />
                {useStadium && (
                  <span className="stadium-abi-dot" data-testid="stadium-ability-dot">
                    <UiIcon name="sparkles" size={11} />
                  </span>
                )}
              </>
            )}
          </button>
          {toolsSuppressed && (
            <span
              className="table-tool-lock"
              data-testid="tools-suppressed"
              title="双方场上宝可梦道具效果失效"
              aria-label="道具失效"
            >
              <UiIcon name="lock" size={10} />
              {!isMobile && "道具失效"}
            </span>
          )}
          {useStadium && (
            <button
              type="button"
              className="table-stadium-use"
              data-testid="use-stadium-btn"
              aria-label={`发动竞技场 · ${stadiumCard.name}`}
              onClick={() => onFireAction(useStadium)}
            >
              发动
            </button>
          )}
        </div>
      ) : (
        isMobile && !isSpectator && <div className="mobile-mid-spacer" aria-hidden="true" />
      )}
      {turnBadge}
    </>
  );
}

export function BattleCenterSeam(props: CenterSeamProps) {
  const {
    isMobile,
    isSpectator,
    mobileGuideBanner,
    dividerColor,
    stadiumCard,
    toolsSuppressed,
    useStadium,
    passAction,
    onSelectStadium,
    onFireAction,
  } = props;
  return (
    <div
      className={`table-mid ${mobileGuideBanner ? "has-mobile-guide" : ""}`.trim()}
      data-has-spectator={isSpectator ? "true" : "false"}
      style={dividerColor ? ({ "--playmat-divider": dividerColor } as CSSProperties) : undefined}
    >
      {props.sweepKey && !mobileGuideBanner && (
        <span
          key={props.sweepKey}
          aria-hidden="true"
          className={playmatStyles.sweep}
          data-fx="turn"
        />
      )}
      {mobileGuideBanner ? (
        <>
          {isMobile && stadiumCard && (
            <button
              type="button"
              className={`mobile-guide-stadium-chip ${useStadium ? "can-abi" : ""}`.trim()}
              data-testid="mobile-guide-stadium-chip"
              aria-label={`查看竞技场 · ${stadiumCard.name}`}
              title={
                toolsSuppressed
                  ? `${stadiumCard.name}（道具失效）`
                  : `查看竞技场 · ${stadiumCard.name}`
              }
              onClick={() => onSelectStadium(stadiumCard)}
            >
              <UiIcon
                name={toolsSuppressed ? "lock" : useStadium ? "sparkles" : "layers"}
                size={12}
              />
              <span>{stadiumCard.name}</span>
            </button>
          )}
          {mobileGuideBanner}
        </>
      ) : (
        <StadiumArea {...props} />
      )}
      {!isSpectator && (
        <button
          type="button"
          className="endbtn"
          data-testid="pass-turn-btn"
          disabled={!passAction}
          onClick={() => passAction && onFireAction(passAction)}
        >
          {describeActionKind("pass")}
        </button>
      )}
    </div>
  );
}
