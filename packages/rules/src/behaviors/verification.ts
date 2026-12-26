import {
  board,
  definition,
  other,
  energyUnits,
  energyIndices,
  field,
  has,
  Unresolved,
  type CardScript,
  type RuleContext,
  type ScriptParams,
} from "@open-poke-dojo/engine";

// Verification cards exercise ordinary script commands. They have no package-specific engine dispatch.
function checkedIndex(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw Error("invalid card index");
  return value;
}
function effect(
  id: string,
  run: (ctx: RuleContext, params: ScriptParams) => number | void,
): CardScript {
  return {
    id: "verify." + id,
    effectExecute(ctx, params) {
      const count = run(ctx, params ?? {});
      ctx.ops.flow.complete(ctx.result(count ?? 1));
    },
  };
}
const borrow: CardScript = {
  id: "verify.borrow",
  borrowable: false,
  canExecuteEffect(s, seat, _source, params) {
    return params?.from !== "rival_hand" || s.players[other(seat)].hand.length > 0;
  },
  effectExecute({ s, seat, ops, result }, params) {
    const from = params?.from;
    if (from !== "own_hand" && from !== "rival_hand" && from !== "rival_discard")
      throw Error("invalid supporter origin");
    if (s.progress.borrowed) throw new Unresolved("nested supporter");
    if (from === "rival_hand" && s.window === "M" && field(s, other(seat), "rps_block"))
      throw new Unresolved("protected hand");
    const rival = s.players[other(seat)];
    const pool =
      from === "own_hand"
        ? s.players[seat].hand
        : from === "rival_hand"
          ? rival.hand
          : rival.discard;
    if (!pool.length) return ops.flow.complete(result(0));
    const cards = pool.filter((id) => {
      const d = definition(s, id);
      return d.category === "trainer" && d.subtype === "supporter";
    });
    return ops.flow.request({ kind: "borrow", from, cards });
  },
};
const contests: CardScript[] = [
  borrow,
  {
    id: "verify.pause",
    pauses: true,
    effectExecute({ s, ops, result }) {
      ops.flow.complete(result(1));
      if (s.config.rules.granular) {
        ops.flow.pause({ kind: "effect" });
        return "yield";
      }
    },
  },
  {
    id: "verify.rps",
    effectExecute({ s, seat, ops, result }, p) {
      if (s.window === "M" && !s.progress.borrowed && field(s, other(seat), "rps_block"))
        return ops.flow.complete(result(0));
      const reward = p?.reward;
      if (reward !== "draw" && reward !== "protect") throw Error("invalid reward");
      return ops.flow.request({ kind: "rps", reward, round: 1 });
    },
  },
  { id: "verify.designate", effectExecute: ({ ops }) => ops.flow.request({ kind: "designation" }) },
  {
    id: "verify.discard_energy",
    effectExecute({ s, ops, result }) {
      if (!energyIndices(s).length) return ops.flow.complete(result(0));
      return ops.flow.request({ kind: "discard_energy" });
    },
  },
  effect("end_requirement", ({ s, seat, ops }, p) =>
    ops.flow.requireEnd(!!s.progress.borrowed || !has(s, s.players[seat].active, String(p.match))),
  ),
  effect("extra_turn", ({ ops }) => ops.flow.queueExtraTurn()),
  effect("force_tails", ({ ops }) => ops.modifiers.lock("tails")),
  effect("trainer_lock", ({ ops }) => ops.modifiers.lock("trainer")),
  effect("gx_survival", ({ s, seat, ops }) => {
    if (energyUnits(s, s.players[seat].active!).length >= 4) ops.modifiers.lock("survival");
  }),
];

export const verificationScripts: readonly CardScript[] = [
  ...contests,
  { id: "verify.declaration", declarationCheck: "external" },
  {
    id: "verify.duel",
    didDeclareAttack({ ops, declaredId }) {
      return ops.flow.request({ kind: "rps", reward: "damage", move: declaredId, round: 1 });
    },
  },
  {
    id: "verify.discard-before",
    didDeclareAttack({ ops, user, seat }) {
      if (user.attachments.length)
        ops.board.detach({ seat, id: user.id }, user.attachments[0]!.card);
    },
  },
  effect("prize_swap", ({ seat, ops }, p) =>
    ops.zones.exchange(seat, { prize: checkedIndex(p.i) }, { prize: checkedIndex(p.j) }),
  ),
  effect("reset_prizes", ({ ops }) => ops.zones.holdPrizes(false)),
  { ...effect("restore_prizes", ({ ops }) => ops.zones.holdPrizes(true)), restoresPrizes: true },
  effect("attach_discard", ({ s, seat, ops }, p) => {
    const player = s.players[seat],
      host = board(player)[checkedIndex(p.target)],
      card = player.discard[checkedIndex(p.index)];
    return host && card ? ops.board.attach({ seat, id: host.id }, card, "discard") : 0;
  }),
  effect("detach", ({ s, seat, ops }, p) => {
    const host = board(s.players[seat])[checkedIndex(p.target)],
      card = host?.attachments[checkedIndex(p.index)]?.card;
    return host && card ? ops.board.detach({ seat, id: host.id }, card) : 0;
  }),
  effect("transfer_energy", ({ s, seat, ops }) => {
    const { active, bench } = s.players[seat],
      to = bench[0],
      energy = active?.attachments.find((a) => a.role.endsWith("energy"));
    if (active && to && energy)
      ops.board.transfer({ seat, id: active.id }, { seat, id: to.id }, energy.card);
  }),
  effect("return_bench", ({ s, seat, ops }) => {
    const e = s.players[seat].bench[0];
    if (e) ops.board.leavePlay({ seat, id: e.id }, "hand", true);
  }),
  effect("return_opponent", ({ s, seat, ops }) => {
    const rival = other(seat);
    return Number(
      !ops.board.leavePlay({ seat: rival, id: s.players[rival].active!.id }, "hand", true).blocked,
    );
  }),
];
