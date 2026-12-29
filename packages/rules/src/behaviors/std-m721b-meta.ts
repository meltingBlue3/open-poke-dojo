import {
  attachmentUnits,
  board,
  definition,
  Energy,
  other,
  pokemon,
  type CardScript,
  type ScriptState,
  type InPlayEntityRecord,
  type AttachmentRecord,
} from "@open-poke-dojo/engine";

import { prerequisite } from "./action-gates.js";

function fire(s: ScriptState, h: InPlayEntityRecord, a: AttachmentRecord) {
  return attachmentUnits(s, h, a).some((unit) => unit.includes(Energy.Fire));
}

export const standardM721bScripts: readonly CardScript[] = [
  prerequisite("std.require-nonempty-deck", (s, seat) => s.players[seat].deck.length > 0),
  {
    id: "std.fire-off",
    canExecuteEffect: (s, seat) =>
      s.players[seat].bench.some((h) => h.attachments.some((a) => fire(s, h, a))),
    effectPrompt({ s, seat, prompt }) {
      return prompt.selectAttachments({
        seat,
        reason: "transfer_energy",
        filter: (a, h) => s.players[seat].bench.includes(h) && fire(s, h, a),
      });
    },
    effectExecute({ s, seat, answer, ops, result }) {
      const active = s.players[seat].active;
      const moved =
        active &&
        answer?.kind === "attachments" &&
        ops.board.transfer({ seat, id: answer.host }, { seat, id: active.id }, answer.cards[0]!);
      ops.flow.complete(result(Number(!!moved)));
    },
  },
  {
    id: "std.toxic-powder",
    manualEffect({ s, host }) {
      if (
        host?.attachments.some(
          (a) => a.role === "pokemon_tool" && definition(s, a.card).name === "驱劲能量 古代",
        )
      )
        return [
          { kind: "condition", side: "self", spec: { kind: "poison" } },
          { kind: "condition", side: "opponent", spec: { kind: "poison" } },
        ];
    },
  },
  {
    id: "std.rocket-factory",
    canExecuteEffect: (s, seat) =>
      s.current === seat && s.progress.supporter === "rocket" && s.players[seat].deck.length > 0,
    effectExecute({ ops, result, seat }) {
      ops.flow.complete(result(ops.zones.draw(seat, 2)));
    },
  },
  {
    id: "std.mimic-gem",
    onQueryCanAttack({ s, seat }) {
      const rival = s.players[other(seat)].active;
      if (!rival || !pokemon(s, rival).ruleTags?.includes("tera")) return false;
    },
  },
  {
    id: "std.rocket-veil",
    onQueryAttackEffectProtection({ s, seat, target }) {
      if (!board(s.players[seat]).includes(target)) return false;
      const form = pokemon(s, target);
      return form.basic && form.name.startsWith("火箭队的");
    },
  },
  {
    id: "std.spherical-shield",
    onQueryAttackEffectProtection: ({ s, seat, target }) => s.players[seat].bench.includes(target),
    onQueryDamage({ s, seat, defender, step }) {
      if (step === "D6" && seat !== s.current && s.players[seat].bench.includes(defender))
        return { prevent: true };
    },
  },
  {
    id: "std.block-ex-damage",
    onQueryDamage({ s, seat, user, host, defender, step }) {
      if (
        step === "D6" &&
        seat !== s.current &&
        host === defender &&
        pokemon(s, user).ruleTags?.includes("ex")
      )
        return { prevent: true };
    },
  },
  {
    id: "std.moss-agate",
    effectExecute({ s, seat, ops, result }) {
      let healed = 0;
      for (const h of s.players[seat].bench) healed += ops.board.heal({ seat, id: h.id }, 100);
      ops.flow.complete(result(healed));
    },
  },
  {
    id: "std.gutsy-swing",
    priority: 20,
    onQueryAttackCost({ zone, user: { conditions: c } }) {
      if (zone === "attack" && (c.exclusive || c.burn || c.poison)) return [];
    },
  },
  {
    id: "std.love-resonance",
    onQueryDamage({ s, seat, step }) {
      if (step !== "D1") return;
      const types = new Set(board(s.players[seat]).map((h) => pokemon(s, h).attribute));
      if (board(s.players[other(seat)]).some((h) => types.has(pokemon(s, h).attribute)))
        return { delta: 120 };
    },
  },
  {
    id: "std.melting-ground",
    onQueryDamage: ({ s, step }) => (step === "D1" && s.stadium ? { delta: 60 } : undefined),
  },
];
