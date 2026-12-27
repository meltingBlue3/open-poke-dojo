import type { CardInstanceId } from "../domain/identity.js";
import {
  scriptId,
  scriptParams,
  type ScriptRef,
  type AttackSlotDefinition,
  type SeatId,
} from "../domain/content.js";
import type { Position, InPlayEntityRecord as Host } from "../state/model.js";
import { board, definition, top } from "../state/board.js";
import { queryEffectiveAbilities } from "../modifiers/abilities.js";
import { suppressed, toolsSuppressed } from "../modifiers/active.js";
import type { CardScript } from "./types.js";
import type { CardHooks, ScriptSource } from "./hooks.js";
import { getCardScript } from "./registry.js";
import { readView } from "./view.js";

export interface BoundScript {
  source: ScriptSource;
  script: CardScript;
}
function append(
  out: BoundScript[],
  hook: keyof CardHooks,
  ref: ScriptRef | undefined,
  source: ScriptSource,
) {
  if (!ref) return;
  const script = getCardScript(ref, source.s.behaviors);
  if (script[hook]) out.push({ source: { ...source, params: scriptParams(ref) }, script });
}
function collectHost(
  out: BoundScript[],
  s: Position,
  seat: SeatId,
  host: Host,
  hook: keyof CardHooks,
) {
  const card = top(host);
  const source = { s, seat, card, host, zone: "board" as const };
  append(out, hook, definition(s, card).script, source);
  for (const ability of queryEffectiveAbilities(s, host)) {
    const grant =
      ability.attachment === undefined ? undefined : host.attachments[ability.attachment];
    append(out, hook, ability.script, { ...source, card: grant?.card ?? card, ability });
  }
  for (const a of host.attachments) {
    if (a.role === "pokemon_tool" && toolsSuppressed(s)) continue;
    if (a.role === "special_energy" && suppressed(s, host)) continue;
    append(out, hook, definition(s, a.card).script, {
      ...source,
      zone: "attachment",
      card: a.card,
    });
  }
}
function collectPassive(out: BoundScript[], s: Position, seat: SeatId, hook: keyof CardHooks) {
  const player = s.players[seat];
  for (const zone of ["discard", "hand", "prizes"] as const) {
    if (!s.behaviors?.passiveHooks[zone].includes(hook)) continue;
    const scan = (card: CardInstanceId) => {
      const ref = definition(s, card).script,
        id = scriptId(ref);
      if (id && s.behaviors?.get(id)?.passiveZones?.includes(zone))
        append(out, hook, ref, { s, seat, zone, card });
    };
    if (zone === "prizes") {
      for (const slot of player.prizes) if (slot.card) scan(slot.card);
    } else player[zone].forEach(scan);
  }
}

/** No global registry or cached position. Suppression is evaluated against the current form. */
export function collectActiveScripts(
  s: Position,
  hook: keyof CardHooks,
  move?: AttackSlotDefinition,
  attackCard?: CardInstanceId,
) {
  const out: BoundScript[] = [];
  if (!s.behaviors?.hooks.includes(hook)) return out;
  for (const seat of [s.current, s.current === "A" ? ("B" as const) : ("A" as const)]) {
    for (const host of board(s.players[seat])) collectHost(out, s, seat, host, hook);
    collectPassive(out, s, seat, hook);
  }
  if (s.stadium) {
    const { card } = s.stadium;
    append(out, hook, definition(s, card).script, {
      s,
      card,
      seat: s.instances[card]!.owner,
      zone: "stadium",
    });
  }
  const user = s.players[s.current].active;
  if (move?.script && user)
    append(out, hook, move.script, {
      s,
      card: attackCard ?? top(user),
      seat: s.current,
      zone: "attack",
      host: user,
    });
  return out.sort(
    (a, b) =>
      (a.script.priority ?? 0) - (b.script.priority ?? 0) ||
      (a.script.id < b.script.id ? -1 : a.script.id > b.script.id ? 1 : 0),
  );
}
export function actionLocked(
  s: Position,
  actor: SeatId,
  action: "item" | "tool" | "stadium" | "supporter" | "basic",
) {
  return collectActiveScripts(s, "onQueryActionLock").some(({ script, source }) =>
    script.onQueryActionLock!(readView({ ...source, actor, action })),
  );
}
