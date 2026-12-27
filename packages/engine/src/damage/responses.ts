import type { DamageResponse } from "../resolution/progress.js";
import { collectActiveScripts } from "../behaviors/active.js";
import { readView } from "../behaviors/view.js";
import { other, scriptId, scriptParams } from "../domain/content.js";
import { remainingHP } from "../modifiers/stats.js";
import { canonical, type Position, type InPlayEntityRecord } from "../state/model.js";
import type { EffectNode, ResolutionFrame } from "../resolution/frame.js";
import { definition } from "../state/board.js";

export function responseNodes(
  s: Position,
  { card, script, params }: DamageResponse,
): EffectNode[] | undefined {
  const def = definition(s, card);
  if (script === undefined) return params === undefined ? def.onActiveAttackDamage : undefined;
  const entry = s.behaviors?.get(script);
  if (!entry?.didTakeAttackDamage || !entry.effectExecute) return;
  const abilities = def.category === "pokemon" ? def.abilities : def.asPokemon?.abilities;
  const refs = [def.script, def.grant?.script, ...(abilities ?? []).map((a) => a.script)];
  if (
    refs.some(
      (ref) => scriptId(ref) === script && canonical(scriptParams(ref)) === canonical(params),
    )
  )
    return [{ kind: "behavior", id: script, ...(params && { params }) }];
}

/** A scripted response is a single script step. A declarative list may itself call a script. */
export function frameResponse(s: Position, frame: ResolutionFrame): DamageResponse | undefined {
  const card = frame.sourceCards[0];
  if (!card || !s.instances[card]) return;
  const [node] = frame.nodes;
  if (node?.kind === "behavior" && frame.nodes.length === 1) {
    const response = { card, script: node.id, ...(node.params && { params: node.params }) };
    if (responseNodes(s, response)) return response;
  }
  return { card };
}

// A lost HP bonus, a direct knockout or counters after damage do not qualify.
export function wasLethalAttack(s: Position, e: InPlayEntityRecord) {
  const strike = s.progress.strike;
  return (
    s.checkpointOrigin === "attack" &&
    strike?.turn === s.turn &&
    strike.lethal.includes(e.id) &&
    remainingHP(s, e) <= 0
  );
}

/** Resolve after survival and before removal (K), or before turn expiry (Z). */
export function attachmentResponses(s: Position) {
  const ko = s.window === "K",
    controller = ko ? other(s.current) : s.current;
  if (ko && s.checkpointOrigin !== "attack") return;
  const hook = ko ? "onHostKnockout" : "onHostTurnEnd";
  const entries = collectActiveScripts(s, hook).filter(({ source, script }) => {
    if (source.zone !== "attachment" || source.seat !== controller || !source.host) return false;
    return (!ko || wasLethalAttack(s, source.host)) && script[hook]!(readView(source));
  });
  if (!entries.length) return;
  const branches = entries.map(({ source, script }): EffectNode[] => [
    {
      kind: "sequence",
      iterationTarget: source.host!.id,
      nodes: [{ kind: "behavior", id: script.id, ...(source.params && { params: source.params }) }],
    },
  ]);
  const nodes: EffectNode[] =
    branches.length === 1 ? branches[0]! : [{ kind: "choose", orderAll: true, branches }];
  return {
    controller,
    nodes,
    cards: entries.map((x) => x.source.card),
    to: ko ? ("checkpoint" as const) : ("Z" as const),
  };
}
