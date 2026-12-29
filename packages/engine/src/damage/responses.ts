import type { DamageResponse } from "../resolution/progress.js";
import { collectActiveScripts, type BoundScript } from "../behaviors/active.js";
import { readView } from "../behaviors/view.js";
import { other, scriptId, scriptParams, type SeatId } from "../domain/content.js";
import { remainingHP } from "../modifiers/stats.js";
import { canonical, type Position, type InPlayEntityRecord } from "../state/model.js";
import type { EffectNode, ResolutionFrame } from "../resolution/frame.js";
import { board, definition } from "../state/board.js";
import type { CardInstanceId } from "../domain/identity.js";

function boundToCard(s: Position, card: CardInstanceId, node: EffectNode, grant: boolean) {
  if (node.kind !== "behavior") return false;
  const def = definition(s, card);
  const abilities = def.category === "pokemon" ? def.abilities : def.asPokemon?.abilities;
  const refs = [def.script, ...(abilities ?? []).map((a) => a.script)];
  if (grant) refs.push(def.grant?.script);
  return refs.some(
    (ref) => scriptId(ref) === node.id && canonical(scriptParams(ref)) === canonical(node.params),
  );
}

export function responseNodes(
  s: Position,
  { card, script, params }: DamageResponse,
): EffectNode[] | undefined {
  if (script === undefined)
    return params === undefined ? definition(s, card).onActiveAttackDamage : undefined;
  const entry = s.behaviors?.get(script);
  if (!entry?.didTakeAttackDamage || !entry.effectExecute) return;
  const node: EffectNode = { kind: "behavior", id: script, ...(params && { params }) };
  if (boundToCard(s, card, node, true)) return [node];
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
// Once execution starts, a payment, draw or transfer can change the original eligibility.
function reserved(s: Position, pair: Response) {
  const root = s.stack[0],
    first = root?.nodes[0];
  if (!root || !s.stack.some((f) => f.stepIndex || f.stepState)) return;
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
function turnEndSources(s: Position, seat: SeatId) {
  return collectActiveScripts(s, "onHostTurnEnd").filter(
    ({ source }) =>
      source.seat === seat &&
      !!source.host &&
      (source.zone === "attachment"
        ? seat === s.current
        : source.zone === "board" && !!source.ability && source.ability.attachment === undefined),
  );
}

/** A mixed, ordered Z frame inherits all source cards. Identify the executing branch. */
export function turnEndSource(s: Position, f: ResolutionFrame) {
  if (s.window !== "Z" || !f.iterationTarget) return;
  const n = f.nodes[f.stepIndex];
  if (n?.kind !== "behavior") return;
  return turnEndSources(s, f.controller).find(
    ({ source, script }) =>
      source.host!.id === f.iterationTarget &&
      script.id === n.id &&
      canonical(source.params) === canonical(n.params) &&
      f.sourceCards.includes(source.card),
  )?.source;
}

function matchBranch(entries: Response[], card: CardInstanceId, nodes: EffectNode[]) {
  return entries.find((e) => e.source.card === card && canonical(branch(e)) === canonical(nodes));
}

/** Match the frozen option order without running eligibility hooks again. */
export function turnEndOrder(s: Position, frame: ResolutionFrame) {
  const step = frame.nodes[frame.stepIndex];
  if (s.window !== "Z" || frame !== s.stack[0] || step?.kind !== "choose" || !step.orderAll) return;
  const live = turnEndSources(s, frame.controller);
  return step.branches.map((nodes, i) => matchBranch(live, frame.sourceCards[i]!, nodes)!.source);
}

/** A resolved Z branch can move its own source. Check its binding, not its new zone. */
export function validTurnEndOrder(s: Position, f: ResolutionFrame) {
  const order = s.stack[1],
    choice = f.nodes[0];
  if (!order?.stepIndex || choice?.kind !== "choose" || !choice.orderAll) return;
  const done = order.nodes.slice(0, order.stepIndex).map(canonical);
  const live = turnEndSources(s, f.controller);
  return (
    f.returnTarget === "Z" &&
    f.nodes.length === 1 &&
    choice.branches.length === f.sourceCards.length &&
    choice.branches.every((nodes, i) => {
      const card = f.sourceCards[i]!;
      if (s.instances[card]?.owner !== f.controller) return false;
      if (matchBranch(live, card, nodes)) return true;
      const first = nodes[0];
      if (nodes.length !== 1 || first?.kind !== "sequence" || first.nodes.length !== 1)
        return false;
      const step = first.nodes[0]!;
      return (
        done.includes(canonical({ kind: "sequence", nodes })) &&
        step.kind === "behavior" &&
        !!s.behaviors?.get(step.id)?.onHostTurnEnd &&
        boundToCard(s, card, step, false)
      );
    })
  );
}

/** Resolve after survival and before removal (K), or before turn expiry (Z). */
export function hostResponses(s: Position, seat = s.current) {
  const ko = s.window === "K",
    controller = ko ? other(s.current) : seat;
  if (ko && s.checkpointOrigin !== "attack") return;
  const entries: Response[] = ko
    ? collectActiveScripts(s, "onHostKnockout").filter(
        ({ source, script }) =>
          source.seat === controller &&
          source.zone === "attachment" &&
          !!source.host &&
          wasLethalAttack(s, source.host) &&
          script.onHostKnockout!(readView(source)),
      )
    : turnEndSources(s, controller).filter(
        (entry) => reserved(s, entry) ?? entry.script.onHostTurnEnd!(readView(entry.source)),
      );
  if (ko)
    entries.push(
      ...energyPairs(s, controller).filter((pair) => reserved(s, pair) ?? eligible(pair)),
    );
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
