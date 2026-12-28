import {
  board,
  pokemon,
  definition,
  type CardScript,
  type ScriptState,
  type SeatId,
  Energy,
  type InPlayEntityRecord,
} from "@open-poke-dojo/engine";
import { makeDiscardRecoveryScript } from "./combinators.js";
import { pkm, colored } from "./card-filters.js";
import { basicType } from "./energy-filters.js";

const discardedPokemon = (s: ScriptState, seat: SeatId) =>
  s.players[seat].discard.filter((c) => definition(s, c).category === "pokemon");

const mimosa: CardScript = {
  id: "w3.mimosa",
  canExecuteEffect: (s, seat) =>
    s.players[seat].deck.length > 0 || discardedPokemon(s, seat).length > 0,
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat,
      zone: "discard",
      reason: "recover_pokemon",
      min: 1,
      max: 5,
      filter: (c) => discardedPokemon(s, seat).includes(c),
    }),
  effectExecute({ seat, answer, ops, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    if (cards.length) {
      ops.zones.move({
        seat,
        from: "discard",
        cards,
        to: "deck",
        position: "bottom",
        reveal: "public",
      });
      ops.flow.shuffle(seat);
    }
    ops.flow.complete(result(cards.length + ops.zones.draw(seat, 3)));
  },
};

const pennyEligible = (s: ScriptState, seat: SeatId, h: InPlayEntityRecord) =>
  pokemon(s, h).basic && (h !== s.players[seat].active || s.players[seat].bench.length > 0);

const penny: CardScript = {
  id: "w3.penny",
  canExecuteEffect: (s, seat) => board(s.players[seat]).some((h) => pennyEligible(s, seat, h)),
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectEntities({
      seat,
      reason: "return_basic",
      filter: (h) => pennyEligible(s, seat, h),
    }),
  effectExecute({ seat, ops, answer, result }) {
    if (answer?.kind !== "entity") throw Error("missing basic host");
    const r = ops.board.leavePlay({ seat, id: answer.entity }, "hand", true);
    ops.flow.complete(result(r.blocked ? 0 : 1, r));
  },
};

const recoverBasicGrass: CardScript = {
  id: "std.recover-basic-grass",
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat,
      zone: "discard",
      reason: "recover_energy",
      min: 1,
      max: 1,
      filter: (c) => basicType(s, c) === Energy.Grass,
    }),
  effectExecute({ seat, answer, ops, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    ops.flow.complete(
      result(ops.zones.move({ seat, from: "discard", to: "hand", cards, reveal: "public" })),
    );
  },
};

export const boardRecoveryScripts: readonly CardScript[] = [
  makeDiscardRecoveryScript("w2.ash", pkm, 5, "deck"),
  makeDiscardRecoveryScript("w2.tulip", colored(Energy.Psychic), 4, "hand"),
  makeDiscardRecoveryScript(
    "w3.nemona",
    (d) => d.name === "妮莫" && d.category === "trainer" && d.subtype === "supporter",
    2,
    "hand",
  ),
  makeDiscardRecoveryScript(
    "w3.recover-supporters",
    (d) => d.category === "trainer" && d.subtype === "supporter",
    2,
    "hand",
  ),
  makeDiscardRecoveryScript(
    "std.recover-basic-lightning",
    (d) => d.category === "energy" && d.basic && !!d.provides?.includes(Energy.Lightning),
    2,
    "hand",
  ),
  recoverBasicGrass,
  mimosa,
  penny,
];
