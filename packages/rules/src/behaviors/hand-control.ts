import {
  definition,
  other,
  type CardInstanceId,
  type CardScript,
  type EffectNode,
  type ScriptState,
  canBenchBasic,
  queryEffectiveBenchLimit,
} from "@open-poke-dojo/engine";
import { pkm } from "./card-filters.js";

const cath: CardScript = {
  id: "w2.bottom-one",
  canExecuteEffect: (s, seat, source) => s.players[seat].hand.some((c) => c !== source),
  effectPrompt: ({ seat, prompt }) =>
    prompt.selectCards({ seat, zone: "hand", max: 1, reason: "bottom_one" }),
  effectExecute({ ops, seat, answer, result }) {
    ops.flow.complete(
      result(
        ops.zones.move({
          seat,
          from: "hand",
          to: "deck",
          position: "bottom",
          cards: answer?.kind === "cards" ? answer.cards : [],
          reveal: "none",
        }),
      ),
    );
  },
};

const returnMons: CardScript = {
  id: "w2.return-pokemon",
  canExecuteEffect: (s, seat) => s.players[seat].hand.some((c) => pkm(definition(s, c))),
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat,
      zone: "hand",
      min: 0,
      max: 2,
      reason: "return_pokemon",
      filter: (c) => pkm(definition(s, c)),
    }),
  effectExecute({ ops, seat, answer, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    const n = ops.zones.move({
      seat,
      from: "hand",
      to: "deck",
      cards,
      position: "bottom",
      reveal: "public",
    });
    ops.flow.complete(result(n));
  },
};

const isPkm = (s: ScriptState, c: CardInstanceId) => definition(s, c).category === "pokemon";

const isBasicPkm = (s: ScriptState, c: CardInstanceId) => canBenchBasic(definition(s, c));

const grabber: CardScript = {
  id: "w3.grabber",
  canExecuteEffect: (s, seat) => s.players[other(seat)].hand.length > 0,
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat: other(seat),
      zone: "hand",
      reason: "inspect_hand_bottom_pokemon",
      max: 1,
      confirmEmpty: true,
      revealAllToActor: true,
      filter: (c) => isPkm(s, c),
    }),
  effectExecute({ seat, ops, answer, result }) {
    const rival = other(seat);
    ops.zones.inspect(rival, "hand");
    const cards = answer?.kind === "cards" ? answer.cards : [];
    if (cards.length)
      ops.zones.move({ seat: rival, from: "hand", to: "deck", position: "bottom", cards });
    ops.flow.complete(result(cards.length));
  },
};

const erika: CardScript = {
  id: "w3.erika",
  canExecuteEffect(s, seat) {
    const rival = other(seat);
    const p = s.players[rival];
    return p.hand.length > 0 && !!p.active && p.bench.length < queryEffectiveBenchLimit(s, rival);
  },
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat: other(seat),
      zone: "hand",
      reason: "inspect_hand_bench_basic",
      max: 1,
      confirmEmpty: true,
      revealAllToActor: true,
      filter: (c) => isBasicPkm(s, c),
    }),
  effectExecute({ seat, s, ops, answer, result }) {
    const rival = other(seat);
    const p = s.players[rival];
    const cards = answer?.kind === "cards" ? answer.cards : [];
    ops.zones.inspect(rival, "hand");
    if (!cards.length) return ops.flow.complete(result(0));
    ops.board.benchFromZone(rival, "hand", cards);
    const h = p.bench.find((x) => x.layers[0]?.card === cards[0]);
    if (!h) return ops.flow.complete(result(0));
    ops.board.switchActive({ seat: rival, id: h.id }, "active");
    ops.flow.complete(result(1));
  },
};

export const handControlScripts: readonly CardScript[] = [
  cath,
  returnMons,
  grabber,
  erika,
  {
    id: "std.discard-opponent-to-three",
    canExecuteEffect: (s, seat) => s.players[other(seat)].hand.length > 3,
    effectExecute({ s, seat, ops, result }) {
      const count = s.players[other(seat)].hand.length - 3;
      if (count <= 0) return ops.flow.complete(result(0));
      ops.flow.pushSubFrame([
        { kind: "move_hand", side: "opponent", destination: "discard", count },
      ]);
    },
  },
  {
    id: "std.ortega",
    canExecuteEffect: (s, seat) => s.players[other(seat)].hand.length > 0,
    effectPromptActor: (_, frame) => (frame.stepState ? other(frame.controller) : frame.controller),
    effectPrompt({ seat, frame, prompt }) {
      if (frame.stepState) return prompt.choose({ values: [0, 1], reason: "optional_draw" });
      return prompt.selectCards({
        seat: other(seat),
        zone: "hand",
        reason: "inspect_hand_bottom",
        max: 1,
        revealAllToActor: true,
      });
    },
    effectExecute({ seat, frame, ops, answer, result }) {
      const rival = other(seat);
      if (frame.stepState) {
        if (answer?.kind !== "option") throw Error("missing draw choice");
        ops.flow.complete(result(1 + ops.zones.draw(rival, answer.option)));
        return;
      }
      if (answer?.kind !== "cards") return ops.flow.complete(result(0));
      ops.zones.inspect(rival, "hand");
      ops.zones.move({
        seat: rival,
        from: "hand",
        to: "deck",
        position: "bottom",
        cards: answer.cards,
      });
      ops.flow.setStepState({ bottomed: true });
    },
    effectValidateStepState(s, frame, data) {
      return (
        Object.keys(data).length === 1 &&
        data.bottomed === true &&
        s.players[other(frame.controller)].deck.length > 0
      );
    },
  },
  {
    id: "std.inspect-opposing-hand",
    effectPrompt: ({ seat, prompt }) =>
      prompt.selectCards({
        seat: other(seat),
        zone: "hand",
        reason: "inspect_hand",
        min: 0,
        max: 0,
        filter: () => false,
        revealAllToActor: true,
        confirmEmpty: true,
      }),
    effectExecute({ s, seat, ops, result }) {
      const rival = other(seat),
        count = s.players[rival].hand.length;
      if (count) ops.zones.inspect(rival, "hand");
      ops.flow.complete(result(count));
    },
  },
  {
    id: "std.trim-both-hands-to-five",
    canExecuteEffect: (s, seat, source) =>
      s.players[other(seat)].hand.length > 5 ||
      s.players[seat].hand.filter((c) => c !== source).length > 5,
    effectExecute({ s, seat, ops, result }) {
      const nodes: EffectNode[] = [];
      for (const side of ["opponent", "self"] as const) {
        const count = s.players[side === "self" ? seat : other(seat)].hand.length - 5;
        if (count > 0) nodes.push({ kind: "move_hand", side, destination: "discard", count });
      }
      if (nodes.length) ops.flow.pushSubFrame(nodes);
      else ops.flow.complete(result(0));
    },
  },
  {
    id: "w4.night-academy",
    canExecuteEffect: (s, seat) => s.players[seat].hand.length > 0,
    effectPrompt: ({ seat, prompt }) =>
      prompt.selectCards({ seat, zone: "hand", max: 1, reason: "top" }),
    effectExecute({ seat, answer, ops, result }) {
      const count = ops.zones.move({
        seat,
        from: "hand",
        to: "deck",
        position: "top",
        cards: answer?.kind === "cards" ? answer.cards : [],
        reveal: "none",
      });
      ops.flow.complete(result(count));
    },
  },
];
