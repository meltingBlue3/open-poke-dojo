import { UiIcon } from "@open-poke-dojo/ui";
import { getEntityAtSlot } from "../logic/models";
import { describeActionKind } from "../logic/actions";
import type { BattleBoardOverlaysProps } from "./overlayTypes";
import type { OverlayAnchors } from "./overlayAnchor";
import { getFieldContextActions, getRetreatDisabledReason } from "./fieldContextActions";
import { fieldContextPosition } from "./fieldContextPosition";
import { renderAttackGroup, renderAbilityGroup, renderRetreatAction } from "./FieldContextGroups";

export function renderFieldContextPopover(props: BattleBoardOverlaysProps, coords: OverlayAnchors) {
  const {
    mode,
    activePrompt,
    selfPlayer,
    catalog,
    isMobile,
    isSpectator,
    onCancelMode,
    onFireAction,
    useSheetInspector = isMobile,
    onOpenMobileInspector,
    onInspectFieldEntity,
    onZoomCard,
  } = props;
  if (mode.kind !== "context" || activePrompt) return null;
  const slot = mode.slot;
  const entity = getEntityAtSlot(selfPlayer, slot);
  if (!entity) return null;
  const card = catalog[entity.print];
  if (!card) return null;
  const actions = getFieldContextActions(props, slot, entity, card);
  const { isSelfActive, slotAbilities, buttons, slotDiscardSelf, assembleActions } = actions;
  const retreatDisabledReason = getRetreatDisabledReason(props, entity);
  const position = fieldContextPosition(coords, slot, isMobile);
  const hasInteractiveActions =
    (!isSpectator && isSelfActive) ||
    slotAbilities.length > 0 ||
    buttons.size > 0 ||
    Boolean(slotDiscardSelf) ||
    assembleActions.length > 0;
  if (!hasInteractiveActions) return null;

  return (
    <div
      className="field-action-popover"
      data-testid="field-action-popover"
      style={position}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="field-popover-handle" aria-hidden="true" />
      <div className="field-popover-hd">
        <div>
          <strong>{card.name}</strong>
          <small>
            HP {entity.hp}/{entity.maxHp ?? card.hp ?? entity.hp}
          </small>
        </div>
        <button
          type="button"
          className="field-popover-close"
          aria-label="关闭操作浮层"
          onClick={onCancelMode}
        >
          <UiIcon name="close" size={14} />
        </button>
      </div>

      <div className="field-popover-body">
        {renderAbilityGroup(props, actions, entity, slot)}
        {renderAttackGroup(props, actions, entity)}
        {renderRetreatAction(props, actions, retreatDisabledReason)}
        {/* Discard self (Fossil/Doll) */}
        {slotDiscardSelf && !isSpectator && (
          <button
            type="button"
            className="popover-act-btn danger"
            data-testid="action-discard-self-btn"
            onClick={() => onFireAction(slotDiscardSelf)}
          >
            {describeActionKind("discard_self")}
          </button>
        )}

        {/* V-UNION Assemble */}
        {assembleActions.map((act, idx) => (
          <button
            key={`asm-${act.group}-${idx}`}
            type="button"
            className="popover-act-btn special"
            data-testid={`action-assemble-${act.group}`}
            onClick={() => onFireAction(act)}
          >
            {describeActionKind("assemble")} · {act.group}
          </button>
        ))}
      </div>

      <div className="field-popover-ft">
        <button
          type="button"
          className="popover-link-btn"
          onClick={() => {
            if (useSheetInspector) {
              props.onSetMode({ kind: "idle" });
              onOpenMobileInspector();
            } else if (onInspectFieldEntity) {
              onInspectFieldEntity("self", slot, card.printId, false);
            } else {
              onZoomCard(card);
            }
          }}
        >
          <UiIcon name="eye" size={13} />
          {useSheetInspector ? "查看详情与附着" : "放大卡面"}
        </button>
      </div>
    </div>
  );
}
