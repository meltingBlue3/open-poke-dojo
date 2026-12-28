import type { DamageResponse } from "../resolution/progress.js";
import { collectActiveScripts, type BoundScript } from "../behaviors/active.js";
import { readView } from "../behaviors/view.js";
import { other, scriptId, scriptParams, type SeatId } from "../domain/content.js";
import { remainingHP } from "../modifiers/stats.js";
import { canonical, type Position, type InPlayEntityRecord } from "../state/model.js";
import type { EffectNode, ResolutionFrame } from "../resolution/frame.js";
import { board, definition } from "../state/board.js";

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

type Response = BoundScript & { target?: InPlayEntityRecord };
function branch({ source, script, target }: Response): EffectNode[] {
  const { params, host } = source;
  const nodes: EffectNode[] = [{ kind: "behavior", id: script.id, ...(params && { params }) }];
  const victim = target && { remainingIterationTargets: [target.id] };
  return [{ kind: "sequence", iterationTarget: host!.id, ...victim, nodes }];
}

type EnergyPair = BoundScript & { target: InPlayEntityRecord };
function energyPairs(s: Position, seat: SeatId) {
  const sources = collectActiveScripts(s, "onKnockoutEnergy");
  if (!sources.length) return [];
  const targets = board(s.players[seat]).filter((e) => wasLethalAttack(s, e));
  const pairs: EnergyPair[] = [];
  for (const { source, script } of sources) {
    const { host, card, ability } = source;
    if (source.seat !== seat || !host) continue;
    if (!ability && !host.attachments.some((a) => a.card === card && a.role === "pokemon_tool"))
      continue;
    for (const target of targets) pairs.push({ source, script, target });
  }
  return pairs;
}
function eligible({ source, script, target }: EnergyPair) {
  return (
    target.attachments.some((a) => a.role.endsWith("energy")) &&
    script.onKnockoutEnergy!(readView({ ...source, target }))
  );
}
// After a transfer, validate the reserved pairs against their sources, not the smaller pool.
function reserved(s: Position, pair: EnergyPair) {
  const root = s.stack[0],
    first = root?.nodes[0];
  if (!root || !s.stack.some((f) => f.stepIndex || f.stepState)) return eligible(pair);
  const branches = first?.kind === "choose" ? first.branches : [root.nodes];
  const key = canonical(branch(pair));
  return branches.some((b, i) => root.sourceCards[i] === pair.source.card && canonical(b) === key);
}
export function knockoutEnergySource(s: Position, f: ResolutionFrame, check = false) {
  const victim = f.remainingIterationTargets?.[0],
    n = f.nodes[f.stepIndex];
  if (s.window !== "K" || !victim || s.stack[0]?.reaction || n?.kind !== "behavior") return;
  const pair = energyPairs(s, f.controller).find(
    ({ source, script, target }) =>
      source.host!.id === f.iterationTarget &&
      target.id === victim &&
      script.id === n.id &&
      canonical(source.params) === canonical(n.params),
  );
  return pair && (!check || f.stepState || eligible(pair)) ? pair : null;
}
/** Resolve after survival and before removal (K), or before turn expiry (Z). */
export function attachmentResponses(s: Position) {
  const ko = s.window === "K",
    controller = ko ? other(s.current) : s.current;
  if (ko && s.checkpointOrigin !== "attack") return;
  const hook = ko ? "onHostKnockout" : "onHostTurnEnd";
  const entries: Response[] = collectActiveScripts(s, hook).filter(({ source, script }) => {
    if (source.zone !== "attachment" || source.seat !== controller || !source.host) return false;
    return (!ko || wasLethalAttack(s, source.host)) && script[hook]!(readView(source));
  });
  if (ko) entries.push(...energyPairs(s, controller).filter((pair) => reserved(s, pair)));
  if (!entries.length) return;
  const branches = entries.map(branch);
  const nodes: EffectNode[] =
    branches.length === 1 ? branches[0]! : [{ kind: "choose", orderAll: true, branches }];
  return {
    controller,
    nodes,
    cards: entries.map((x) => x.source.card),
    to: ko ? ("checkpoint" as const) : ("Z" as const),
  };
}
