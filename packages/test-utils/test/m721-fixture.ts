import { expect } from "vitest";
import {
  advanceMatch,
  createMatch,
  legalActions,
  handRefs,
  definition as face,
  type MatchConfig,
  type Action,
  type Decision,
  type SeatId,
  type CardScript,
  evolutionPermission,
  createScriptSet,
  type EffectNode,
  hasRuleBox,
  effectiveTools,
} from "@open-poke-dojo/engine";
import { standardRuleset } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { definition } from "../../cards/src/package/definition.js";
import { command, permutation } from "../src/index.js";
import { mon, trainer, energy, catalogFor, checkState } from "./dsl-composability-fixture.js";
export const scripts = createScriptSet([
  {
    id: "waive",
    onQueryAttackCost: ({ host, user }) => (host === user ? { reduceAny: 1 } : undefined),
  },
  { id: "rewrite", onQueryAttackCost: ({ zone }) => (zone === "attack" ? [11] : undefined) },
  {
    id: "gate",
    onQueryHandPlay: ({ s, seat, host, actor, candidate }) =>
      actor !== seat &&
      host &&
      effectiveTools(s, host).length &&
      candidate.ruleTags?.includes("ace_spec")
        ? false
        : undefined,
  },
  {
    id: "speed",
    onQueryEvolution: ({ s, seat, host, target }) =>
      host === target && s.players[seat].active === host ? { allowTiming: true } : undefined,
  },
  {
    id: "alias",
    onQueryEvolution: ({ host, target, candidate, from }) =>
      host === target &&
      from === "hand" &&
      candidate.category === "pokemon" &&
      candidate.evolvesFrom === "base"
        ? { allowLine: true }
        : undefined,
  },
  {
    id: "share",
    borrowAttacks: ({ candidate, from }) =>
      from === "previous" || candidate.name.startsWith("team"),
  },
  { id: "copy", copyDiscardedTop: (d) => !hasRuleBox(d) },
  {
    id: "lock",
    onQueryCanAttack: ({ s, seat, move }) =>
      s.players[seat].previousAttacks?.some((x) => x.name === move.name) ? false : undefined,
  },
  {
    id: "bonus",
    wouldKnockOut: ({ s, seat, victim, target }) =>
      seat !== victim && target === s.players[victim].active
        ? { prizeDelta: 1, coinKey: "group" }
        : undefined,
  },
  {
    id: "seal",
    passiveZones: ["discard"],
    canLeaveDiscard: ({ card, candidate, to }) =>
      card === candidate && ["deck", "hand"].includes(to) ? false : undefined,
  },
  {
    id: "aura",
    canLeaveDiscard: ({ s, seat, actor, candidate, to, cause }) =>
      actor !== seat &&
      actor === s.instances[candidate]!.owner &&
      to === "hand" &&
      ["trainer", "ability"].includes(cause)
        ? false
        : undefined,
  },
  { id: "mute", onQuerySuppression: ({ slot }) => !!slot.script },
  {
    id: "tax",
    onQueryAttackCost({ seat, host, s, cost, user }) {
      if (host === s.players[seat].active && user === s.players[seat === "A" ? "B" : "A"].active)
        return [...cost, 11];
    },
  },
  {
    id: "search",
    effectPrompt({ seat, s, frame, prompt }) {
      const p = s.players[seat],
        plan = frame.stepState;
      const first =
        plan?.kind === "behavior" ? p.deck.find((id) => id === plan.data.first) : undefined;
      return prompt.selectCards({
        seat,
        zone: "deck",
        min: 0,
        max: 1,
        reason: "evolve_from_deck",
        filter(id) {
          const next = face(s, id);
          if (next.category !== "pokemon") return false;
          if (first) return next.stage === "stage2" && next.evolvesFrom === face(s, first).name;
          const permission = evolutionPermission(s, p.active!, next, "deck");
          return next.stage === "stage1" && permission.line && permission.timing;
        },
      });
    },
    effectValidateStepState(s, frame, data) {
      return (
        Object.keys(data).length === 1 &&
        s.players[frame.controller].deck.some((id) => id === data.first)
      );
    },
    effectExecute({ seat, s, ops, answer, result, frame }) {
      const p = s.players[seat],
        plan = frame.stepState,
        cards = answer?.kind === "cards" ? answer.cards : [];
      if (plan?.kind === "behavior") cards.unshift(p.deck.find((id) => id === plan.data.first)!);
      else if (cards.length) return ops.flow.setStepState({ first: cards[0] });
      if (!ops.board.evolveChain({ seat, id: p.active!.id }, cards))
        throw Error("invalid test plan");
      ops.flow.complete(result(cards.length));
    },
  },
  {
    id: "rescue",
    effectPrompt: ({ seat, prompt, s }) =>
      prompt.selectCards({
        seat,
        zone: "discard",
        destination: "hand",
        reason: "recover",
        max: 1,
        filter: (id) => face(s, id).category === "pokemon",
      }),
    effectExecute({ seat, ops, answer, result }) {
      const cards = answer?.kind === "cards" ? answer.cards : [];
      ops.flow.complete(result(ops.zones.move({ seat, from: "discard", to: "hand", cards })));
    },
  },
  {
    id: "extra",
    effectExecute({ ops, result }) {
      ops.flow.queueExtraTurn();
      ops.flow.complete(result(1));
    },
  },
  {
    id: "mill",
    effectExecute({ ops, s, seat, result }) {
      ops.flow.complete(
        result(
          ops.zones.move({
            seat,
            from: "deck",
            to: "discard",
            cards: s.players[seat].deck.slice(0, 2),
          }),
        ),
      );
    },
  },
  {
    id: "blocked",
    effectExecute({ ops, s, seat, result }) {
      ops.flow.complete(
        result(
          ops.zones.move({
            seat,
            from: "discard",
            to: "hand",
            cards: s.players[seat].discard.slice(0, 2),
          }),
        ),
      );
    },
  },
  ...["fresh", "retain", "chain", "single", "exchange_top"].map((id): CardScript => ({
    id,
    effectExecute({ ops, s, seat, result }) {
      const p = s.players[seat],
        target = { seat, id: p.active!.id };
      const ok =
        id === "fresh" || id === "retain" || id === "exchange_top"
          ? ops.board.replaceInPlace(target, p.deck[0]!, "deck", id)
          : ops.board.evolveChain(target, p.deck.slice(0, id === "single" ? 1 : 2));
      ops.flow.complete(result(Number(ok)));
    },
  })),
]);
export const skill = (id: string) => ({ id, name: id, script: id });
export const hit = (id: string, damage = 10) => ({ id, name: id, cost: [], damage });
export const body = (id: string): EffectNode => ({ kind: "behavior", id });
export const item = (id: string) => trainer(id, [body(id)]);
export const mute = { ...trainer("quiet", []), subtype: "stadium", script: "mute" };
export function game(
  extra: unknown[],
  hand: string[],
  opts: {
    B?: string[];
    bench?: number;
    otherBench?: number;
    tail?: string[];
    tape?: (boolean | number[])[];
  } = {},
) {
  const defs = [energy("basic"), mon("other"), ...extra].map((d) => definition.parse(d));
  const deck = (a: string[], tail: string[] = []) => [
    ...a,
    ...Array<string>(14 - a.length).fill("cn:1"),
    ...tail,
    ...Array<string>(46 - tail.length).fill("cn:1"),
  ];
  const c: MatchConfig = {
    matchId: "probe",
    rules: {
      ...standardRuleset,
      format: "era-probe",
      granular: true,
      firstTurn: { attack: true, supporter: true },
    },
    content: {
      version: "probe",
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
      prints: Object.fromEntries(
        defs.map((d, i) => [
          "cn:" + (i + 1),
          { gameplayId: d.gameplayId, printId: "cn:" + (i + 1), formats: ["era-probe"] },
        ]),
      ),
    },
    decks: { A: deck(hand, opts.tail), B: deck(opts.B ?? ["cn:2"]) },
    random: {
      version: "scripted-tape-v1",
      tape: [true, permutation(), permutation(), ...(opts.tape ?? [])],
    },
  };
  const catalog = catalogFor(defs);
  defs.forEach((d, i) => {
    catalog["cn:" + (i + 1)]!.formats = ["era-probe"];
    if (d.category === "pokemon") catalog["cn:" + (i + 1)]!.stage = d.stage ?? "basic";
  });
  expect(auditContentBundle(c.content, catalog, [], c.rules, scripts).errors).toEqual([]);
  let s = createMatch(c, scripts).state;
  function run(intent: Action | Decision, seat: SeatId = s.current) {
    const r = advanceMatch(s, command(s, seat, intent), scripts);
    if (r.status !== "candidate")
      throw Error(JSON.stringify([intent, r.status, s.next, legalActions(s, seat, scripts)]));
    s = r.state;
    if (s.turn) checkState(s, scripts);
    return s;
  }
  run({ kind: "order", choice: "first" }, "A");
  for (const seat of ["A", "B"] as const) {
    const h = handRefs(s, seat);
    run(
      {
        kind: "placement",
        active: h[0]!,
        bench: h.slice(1, 1 + ((seat === "A" ? opts.bench : opts.otherBench) ?? 0)),
      },
      seat,
    );
  }
  function actions() {
    return legalActions(s, s.current, scripts);
  }
  function ref(name: string) {
    return handRefs(s, s.current)[
      s.players[s.current].hand.findIndex((x) => face(s, x).name === name)
    ]!;
  }
  return {
    get s() {
      return s;
    },
    run,
    actions,
    ref,
    pass: () => run({ kind: "pass" }),
    play: (name: string) => run({ kind: "trainer", cards: [ref(name)] }),
    attack: (attack: string) => run({ kind: "attack", attack }),
    attach: () => run({ kind: "attach", card: ref("basic"), target: 0 }),
  };
}
