import type { SeatId } from "../domain/content.js";
import { actionSourceRef, type CardAction } from "../domain/card-action.js";
import { abilityAvailable } from "../usage/index.js";
import { board, remainingHP, handRefs } from "../state/queries.js";
import { canonical, type Action, type Position } from "../state/model.js";
import { handPlayLocked, Unresolved } from "../modifiers/rules.js";
import { collectActiveScripts, handAllowed, type BoundScript } from "./active.js";
import type { ScriptSource } from "./hooks.js";
import { readView } from "./view.js";

function publicRef({ s, seat, zone, host, card }: ScriptSource) {
  const version = s.commitVersion;
  const p = s.players[seat];
  if (zone === "discard")
    return actionSourceRef({ zone, seat, version, index: p.discard.indexOf(card) });
  if (zone === "stadium") return actionSourceRef({ zone, seat, version, index: 0 });
  if (!host) return;
  const index = board(p).indexOf(host);
  const attachment = host.attachments.findIndex((a) => a.card === card);
  return actionSourceRef(
    attachment < 0
      ? { zone: "board", seat, version, index }
      : { zone: "attachment", seat, version, index, attachment },
  );
}

function* mainSources(s: Position, seat: SeatId) {
  for (const { source, script } of collectActiveScripts(s, "legalMainActions")) {
    if (source.seat !== seat) continue;
    if (
      source.ability &&
      (!source.host || !abilityAvailable(s.players[seat], source.host.id, source.ability))
    )
      continue;
    const sourceRef = publicRef(source);
    if (sourceRef) yield { sourceRef, script, source };
  }
}
export function sourceForAction(s: Position, seat: SeatId, action: CardAction) {
  const candidates = [...mainSources(s, seat)].filter(
    (entry) => entry.sourceRef === action.sourceRef && entry.script.id === action.scriptId,
  );
  if (candidates.length < 2 || candidates.every((x) => !x.source.params)) return candidates[0];
  // Public positions identify a host, not a binding. Never expose parameters on the wire.
  const selected = candidates.filter((entry) =>
    offers(entry).some((a) => canonical(a) === canonical(action)),
  );
  if (selected.length > 1) throw new Unresolved("ambiguous card action binding", [action.scriptId]);
  return selected[0];
}
function offers({ source, script, sourceRef }: BoundScript & { sourceRef: string }) {
  const { s, seat } = source;
  return script.legalMainActions!({
    ...readView(source),
    handPlayLocked: handPlayLocked(s),
    remainingHP(entity) {
      const host = board(s.players[seat]).find((e) => e.id === entity.id);
      if (!host) throw Error("missing script HP target");
      return remainingHP(s, host);
    },
    action(targets) {
      return {
        kind: "card_action",
        scriptId: script.id,
        sourceRef,
        ...(targets?.length ? { targets: [...targets] } : {}),
      };
    },
  });
}

export function collectScriptMainActions(s: Position, seat: SeatId): Action[] {
  const actions = new Map<string, Action>();
  let batchHand: string[] | undefined;
  for (const entry of mainSources(s, seat)) {
    const { sourceRef, script } = entry;
    for (const action of offers(entry)) {
      if (action.kind === "card_action") {
        if (action.sourceRef !== sourceRef || action.scriptId !== script.id)
          throw Error("invalid card action source");
        if (
          action.targets &&
          (!action.targets.length ||
            action.targets.length > 60 ||
            action.targets.some((n) => !Number.isSafeInteger(n) || n < 0 || n >= 60))
        )
          throw Error("invalid card action targets");
        const { targets } = action;
        const safe: CardAction = {
          kind: "card_action",
          sourceRef,
          scriptId: script.id,
          ...(targets ? { targets: [...targets] } : {}),
        };
        actions.set(canonical(safe), safe);
        continue;
      }
      const refs = (batchHand ??= handRefs(s, seat));
      if (
        action.kind !== "attach_batch" ||
        !board(s.players[seat])[action.target] ||
        !action.cards.length ||
        new Set(action.cards).size !== action.cards.length ||
        action.cards.some((card) => !refs.includes(card))
      )
        throw Error("invalid batch action");
      if (
        action.cards.some(
          (card) => !handAllowed(s, seat, s.players[seat].hand[refs.indexOf(card)]!),
        )
      )
        continue;
      const batch: Action = {
        kind: "attach_batch",
        cards: [...action.cards],
        target: action.target,
      };
      actions.set(canonical(batch), batch);
    }
  }
  return [...actions.values()];
}
