import type { CardInstanceId } from "../domain/identity.js";
import { other, scriptId, scriptParams } from "../domain/content.js";
import type { CardDefinition, ScriptRef, AttackSlotDefinition, SeatId } from "../domain/content.js";
import type { Position, InPlayEntityRecord as Host } from "../state/model.js";
import { board, definition, pokemon, top } from "../state/board.js";
import { queryEffectiveAbilities } from "../modifiers/abilities.js";
import { suppressed, toolsSuppressed } from "../modifiers/active.js";
import type { CardScript } from "./types.js";
import type { CardHooks, ScriptSource } from "./hooks.js";
import { compareScripts, getCardScript } from "./registry.js";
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
type Collection = { out: BoundScript[]; s: Position; seat: SeatId; hook: keyof CardHooks };
function collectHost({ out, s, seat, hook }: Collection, host: Host) {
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
    const ref = definition(s, a.card).script;
    append(out, hook, ref, { ...source, zone: "attachment", card: a.card });
  }
}
function collectPassive({ out, s, seat, hook }: Collection) {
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
  for (const seat of [s.current, other(s.current)]) {
    const collection = { out, s, seat, hook };
    for (const host of board(s.players[seat])) collectHost(collection, host);
    collectPassive(collection);
  }
  if (s.stadium) {
    const { card } = s.stadium;
    const seat = s.instances[card]!.owner;
    append(out, hook, definition(s, card).script, { s, card, seat, zone: "stadium" });
  }
  const seat = s.current,
    host = s.players[seat].active;
  if (move?.script && host) {
    const copied = s.progress.strike?.copied;
    const card = attackCard ?? (copied?.slot === move.id ? copied.source : top(host));
    append(out, hook, move.script, { s, card, seat, zone: "attack", host });
  }
  return out.sort((a, b) => compareScripts(a.script, b.script));
}
export function handAllowed(s: Position, actor: SeatId, id: CardInstanceId) {
  return !collectActiveScripts(s, "onQueryHandPlay").some(
    ({ script, source }) =>
      script.onQueryHandPlay!(readView({ ...source, actor, candidate: definition(s, id) })) ===
      false,
  );
}
export function evolutionPermission(
  s: Position,
  target: Host,
  candidate: CardDefinition,
  from: "hand" | "deck",
) {
  const grants = collectActiveScripts(s, "onQueryEvolution").map(({ script, source }) =>
    script.onQueryEvolution!(readView({ ...source, target, candidate, from })),
  );
  const seat = s.instances[top(target)]!.owner;
  const timing =
    target.lastEvolvedTurn !== s.turn &&
    (grants.some((g) => g?.allowTiming) ||
      (s.players[seat].personalTurns > 1 &&
        target.evolutionEligibleTurn < s.turn &&
        target.enteredPlayTurn < s.turn));
  const line =
    candidate.category === "pokemon" &&
    !candidate.basic &&
    !!candidate.evolvesFrom &&
    (candidate.evolvesFrom === pokemon(s, target).name || grants.some((g) => g?.allowLine));
  return { timing, line };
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
