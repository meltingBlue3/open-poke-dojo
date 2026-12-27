import { board, pokemon, type CardScript, Energy } from "@open-poke-dojo/engine";
import { makeHandAttachEffectScript } from "./combinators.js";

const reserve: CardScript = {
  id: "w2.prism",
  onQueryProvidedEnergy: ({ s, host }) =>
    host && pokemon(s, host).basic
      ? [Object.values(Energy).filter((x) => x !== Energy.Colorless)]
      : undefined,
};

const ignition: CardScript = {
  id: "w2.ignition",
  onQueryProvidedEnergy: ({ s, host }) =>
    host && !pokemon(s, host).basic && pokemon(s, host).stage !== "vunion"
      ? Array.from({ length: 3 }, () => [Energy.Colorless])
      : undefined,
  onTurnEnd: ({ seat, s }) => (s.current === seat ? "discard" : undefined),
};

const healHost: CardScript = {
  id: "w2.heal-attached",
  validateParams: (p) => !!p && typeof p.host === "string" && Object.keys(p).length === 1,
  effectExecute({ s, ops, result, seat }, p) {
    const h = board(s.players[seat]).find((x) => x.id === p?.host);
    ops.flow.complete(result(h ? ops.board.heal({ seat, id: h.id }, 30) : 0));
  },
};

export const energySpecialScripts: readonly CardScript[] = [
  reserve,
  ignition,
  healHost,
  makeHandAttachEffectScript({
    id: "w2.medical",
    effect: (host) => [{ kind: "behavior", id: "w2.heal-attached", params: { host } }],
  }),
  makeHandAttachEffectScript({ id: "w2.enrich", effect: () => [{ kind: "draw_cards", count: 4 }] }),
];
