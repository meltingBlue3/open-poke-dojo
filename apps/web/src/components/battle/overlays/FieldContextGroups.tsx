import { EnergyIcon, UiIcon } from "@open-poke-dojo/ui";
import type { ProjectedEntityShape } from "../../../utils/battleHud";
import { describeActionKind, getAttackDisabledReason } from "../logic/actions";
import { actionSource } from "@open-poke-dojo/engine";
import { countScriptChoices } from "../logic/actions";
import { actionName } from "../presentation";
import { CardActionButton } from "../CardActionControls";
import type { BattleBoardOverlaysProps } from "./overlayTypes";
import type { FieldContextActions } from "./fieldContextActions";

export function renderAttackGroup(
  {
    envelope,
    isSpectator,
    askAttack,
    onRequestConfirmAttack,
    onFireAction,
    isMyTurn,
    seat,
  }: Pick<
    BattleBoardOverlaysProps,
    | "envelope"
    | "isSpectator"
    | "askAttack"
    | "onRequestConfirmAttack"
    | "onFireAction"
    | "isMyTurn"
    | "seat"
  >,
  { isSelfActive, allAttackSlots, slotAttacks }: FieldContextActions,
  entity: ProjectedEntityShape,
) {
  const view = envelope.view;
  return (
    isSelfActive &&
    !isSpectator &&
    allAttackSlots.length > 0 && (
      <div className="field-popover-group">
        {allAttackSlots.map((atk) => {
          const legal = slotAttacks.find((a) => a.attack === atk.id);
          return (
            <button
              key={atk.id}
              type="button"
              className={`popover-act-btn attack ${legal ? "" : "disabled"}`}
              data-testid={`attack-btn-${atk.id}`}
              disabled={!legal}
              onClick={() =>
                legal && (askAttack ? onRequestConfirmAttack(legal) : onFireAction(legal))
              }
            >
              <div className="popover-act-row">
                <span className="popover-cost-pips">
                  {atk.cost.length === 0 ? (
                    <span className="zero-cost-chip">0</span>
                  ) : (
                    atk.cost.map((c, idx) => (
                      <EnergyIcon key={`${atk.id}-c-${idx}`} code={c} size={13} />
                    ))
                  )}
                </span>
                <span className="popover-act-name">{atk.name}</span>
                {atk.damage > 0 && <strong className="popover-dmg">{atk.damage}</strong>}
              </div>
              {!legal && (
                <span className="popover-disabled-hint">
                  {getAttackDisabledReason({
                    isMyTurn,
                    turn: view.turn,
                    firstPlayer: view.firstPlayer,
                    seat,
                    entity,
                    attackCost: atk.cost,
                  })}
                </span>
              )}
            </button>
          );
        })}
      </div>
    )
  );
}

export function renderAbilityGroup(
  {
    isSpectator,
    catalog,
    onSetMode,
    onFireAction,
  }: Pick<BattleBoardOverlaysProps, "isSpectator" | "catalog" | "onSetMode" | "onFireAction">,
  { slotAbilities, buttons, abilityName }: FieldContextActions,
  entity: ProjectedEntityShape,
  slot: number,
) {
  return (
    !isSpectator &&
    (slotAbilities.length > 0 || buttons.size > 0 || Boolean(entity.usedAbilityNames?.length)) && (
      <div className="field-popover-group">
        {[...buttons].map(([key, actions]) => {
          const first = actions[0]!;
          const { attachment } = actionSource(first.sourceRef)!;
          const print = attachment === undefined ? entity.print : entity.attachments[attachment];
          const mode = {
            kind: "card_action" as const,
            sourceSlot: slot,
            scriptId: first.scriptId,
            ...(attachment === undefined ? {} : { attachment }),
          };
          return (
            <CardActionButton
              key={key}
              name={actionName(catalog, print, first.scriptId)}
              scriptChoiceCount={first.targets ? countScriptChoices(actions) : 0}
              onSelect={() => (first.targets ? onSetMode(mode) : onFireAction(first))}
            />
          );
        })}
        {slotAbilities.map((ab, idx) => (
          <button
            key={`ab-${ab.slot}-${idx}`}
            type="button"
            className="popover-act-btn ability"
            data-testid={`ability-btn-${ab.slot}`}
            onClick={() => onFireAction(ab)}
          >
            <div className="popover-act-row">
              <UiIcon name="sparkles" size={13} />
              <span className="popover-act-name">特性 · {abilityName(ab)}</span>
            </div>
          </button>
        ))}
        {entity.usedAbilityNames?.map((name, index) => (
          <button key={index} type="button" className="popover-act-btn ability" disabled>
            <div className="popover-act-row">
              <UiIcon name="check" size={13} />
              <span className="popover-act-name">特性 · {name}</span>
              <span>本回合已用</span>
            </div>
          </button>
        ))}
      </div>
    )
  );
}

export function renderRetreatAction(
  {
    isSpectator,
    retreatActions,
    retreatAnalysis,
    onStartRetreat,
  }: Pick<
    BattleBoardOverlaysProps,
    "isSpectator" | "retreatActions" | "retreatAnalysis" | "onStartRetreat"
  >,
  { isSelfActive }: FieldContextActions,
  retreatDisabledReason: string,
) {
  return (
    isSelfActive &&
    !isSpectator && (
      <button
        type="button"
        className={`popover-act-btn retreat ${retreatActions.length > 0 ? "" : "disabled"}`}
        data-testid="retreat-btn"
        disabled={retreatActions.length === 0}
        onClick={onStartRetreat}
      >
        <div className="popover-act-row">
          <UiIcon name="swap" size={13} />
          <span className="popover-act-name">
            {describeActionKind("retreat")}
            {retreatActions.length > 0
              ? retreatAnalysis.isFree
                ? "（免费）"
                : `（费用 ${retreatAnalysis.requiredCost}）`
              : ""}
          </span>
        </div>
        {retreatActions.length === 0 && (
          <span className="popover-disabled-hint">{retreatDisabledReason}</span>
        )}
      </button>
    )
  );
}
