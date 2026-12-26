import type { DamageResponse } from "../resolution/progress.js";
import type { Position } from "../state/model.js";
import type { EffectNode, ResolutionFrame } from "../resolution/frame.js";
import { definition } from "../state/board.js";

export function responseNodes(
  s: Position,
  { card, script }: DamageResponse,
): EffectNode[] | undefined {
  const def = definition(s, card);
  if (script === undefined) return def.onActiveAttackDamage;
  const entry = s.behaviors?.get(script);
  if (!entry?.didTakeAttackDamage || !entry.effectExecute) return;
  const abilities = def.category === "pokemon" ? def.abilities : def.asPokemon?.abilities;
  if (
    def.script === script ||
    def.grant?.script === script ||
    abilities?.some((a) => a.script === script)
  )
    return [{ kind: "behavior", id: script }];
}

/** A scripted response is a single script step. A declarative list may itself call a script. */
export function frameResponse(s: Position, frame: ResolutionFrame): DamageResponse | undefined {
  const card = frame.sourceCards[0];
  if (!card || !s.instances[card]) return;
  const [node] = frame.nodes;
  if (node?.kind === "behavior" && frame.nodes.length === 1 && node.params === undefined) {
    const response = { card, script: node.id };
    if (responseNodes(s, response)) return response;
  }
  return { card };
}
