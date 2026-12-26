import { attachmentOps, combatOps, flowOps, prizeOps, zonesOps } from "../operations.js";
import { attachmentUnits } from "../../modifiers/index.js";
import { other } from "../../domain/content.js";
import { opponentEnergyIndices } from "../../choices/filters.js";
import { board, definition, handRefs, top } from "../../state/queries.js";
import { energyIndices } from "../../modifiers/rules.js";
import { defineHandler, type NodeOf, type EffectExecContext } from "./types.js";
import { cardPrompt, completeHandler } from "./shared.js";

function executeAttachDiscard(
  { tx, result }: EffectExecContext,
  n: NodeOf<"attach_discard" | "detach">,
) {
  flowOps.complete(tx, result(attachmentOps.attachmentEffect(tx, n)));
}

export const combatBoardHandlers = Object.freeze([
  defineHandler("discard_all_self_energy", {
    execute({ tx, s, seat, result }) {
      const p = s.players[seat];
      const host = p.active!;
      const cards = host.attachments
        .filter((a) => a.role === "special_energy" || a.role === "basic_energy")
        .map((a) => a.card);
      attachmentOps.removeBoardEnergy(tx, cards, false);
      flowOps.complete(tx, result(cards.length));
    },
  }),
  defineHandler("select_attack_resource", {
    projectPromptMeta(_s, _frame, prompt, _seat, n) {
      if (n.mode === "reveal_prize" && prompt.kind === "choose_option")
        return { kind: "prize", prizeAction: "reveal" };
    },
    prompt({ s, seat, generation, base }, n) {
      const p = s.players[seat];
      if (n.mode === "reveal_prize") {
        const options = p.prizes.filter((x) => x.card && !x.faceUp).map((x) => x.slot);
        return options.length ? { ...base, kind: "choose_option", reason: n.mode, options } : null;
      }
      const hand = n.mode === "discard_hand_energy";
      const candidates = hand
        ? p.hand.flatMap((id, i) => {
            const card = definition(s, id);
            return card.category === "energy" && card.provides?.includes(n.attribute)
              ? [{ searchRef: handRefs(s, seat)[i]!, print: s.instances[id]!.printId }]
              : [];
          })
        : board(p).flatMap((host, i) =>
            host.attachments.flatMap((a, j) =>
              attachmentUnits(s, host, a).some((u) => u.includes(n.attribute))
                ? [
                    {
                      searchRef: ["attached", seat, generation, i, j].join("-"),
                      print: s.instances[a.card]!.printId,
                      owner: seat,
                      host: i,
                    },
                  ]
                : [],
            ),
          );
      if (!candidates.length) return null;
      return cardPrompt(
        base,
        hand ? "hand" : "attachment",
        n.mode,
        candidates.map((c) => c.searchRef),
        { min: 0, max: candidates.length },
        { candidates, allowZero: true },
      );
    },
    execute({ tx, s, seat, answer: d, result }, n) {
      const p = s.players[seat];
      if (n.mode === "reveal_prize") {
        const id = d?.kind === "choose_option" ? prizeOps.flipPrize(tx, d.option) : null;
        const card = id && definition(s, id);
        flowOps.complete(
          tx,
          result(
            card && card.category === "energy" && card.provides?.includes(n.attribute) ? 1 : 0,
          ),
        );
      } else {
        const cards =
          d?.kind === "select_cards"
            ? d.cards.map((ref) => {
                if (n.mode === "discard_hand_energy")
                  return p.hand[handRefs(s, seat).indexOf(ref)]!;
                const [host, index] = ref.split("-").slice(-2).map(Number);
                return board(p)[host!]!.attachments[index!]!.card;
              })
            : [];
        if (n.mode === "discard_hand_energy") zonesOps.discard(tx, cards);
        flowOps.complete(tx, result(cards.length, { selectedCards: cards }));
      }
    },
  }),
  defineHandler("discard_energy", {
    execute({ tx, s, result }) {
      if (energyIndices(s).length) {
        flowOps.request(tx, { kind: "discard_energy" });
        return "yield";
      }
      flowOps.complete(tx, result(0));
    },
  }),
  defineHandler("discard_energy_units", {
    prompt({ s, seat, generation, base }, n) {
      const p = s.players[seat];
      const host = p.active;
      if (!host) return null;
      const candidates = host.attachments.flatMap((a, i) => {
        const units = attachmentUnits(s, host, a).length;
        return units
          ? [
              {
                searchRef: ["attachment", seat, generation, i].join("-"),
                print: s.instances[a.card]!.printId,
                units,
              },
            ]
          : [];
      });
      if (!candidates.length) return null;
      const requiredUnits = Math.min(
        n.count,
        candidates.reduce((sum, c) => sum + c.units, 0),
      );
      const sorted = candidates.map((c) => c.units).sort((a, b) => b - a);
      let min = 0,
        sum = 0;
      while (sum < requiredUnits) sum += sorted[min++]!;
      return cardPrompt(
        base,
        "attachment",
        n.kind,
        candidates.map((c) => c.searchRef),
        { min, max: Math.min(candidates.length, requiredUnits) },
        { candidates, requiredUnits },
      );
    },
    execute({ tx, s, seat, prompt, answer: d, result }) {
      const p = s.players[seat];
      if (!prompt) {
        flowOps.complete(tx, result(0));
        return;
      }
      if (d?.kind !== "select_cards") throw Error("energy discard required");
      const indices = d.cards.map((ref) => Number(ref.split("-").at(-1))).sort((a, b) => b - a);
      const cards = indices.map((i) => p.active!.attachments[i]!.card);
      for (const i of indices) attachmentOps.detach(tx, p.active!, i);
      flowOps.complete(tx, result(cards.length, { selectedCards: cards }));
    },
  }),
  defineHandler("discard_opponent_energy", {
    prompt({ s, seat, generation, base }, n) {
      if (n.count === "all") return null;
      const host = s.players[other(seat)].active;
      const indices = opponentEnergyIndices(s, seat, n);
      if (!host || !indices.length) return null;
      const candidates = indices.map((i) => ({
        searchRef: ["attachment", seat, generation, i].join("-"),
        print: s.instances[host.attachments[i]!.card]!.printId,
        owner: other(seat),
        host: 0,
      }));
      const count = Math.min(n.count ?? 1, candidates.length);
      return cardPrompt(
        base,
        "attachment",
        n.kind,
        candidates.map((c) => c.searchRef),
        count,
        { candidates },
      );
    },
    execute({ tx, s, seat, answer: d, result }, n) {
      const host = s.players[other(seat)].active!;
      const qualifying = opponentEnergyIndices(s, seat, n);
      const indices = (
        n.count === "all"
          ? qualifying
          : d?.kind === "select_cards"
            ? d.cards.map((ref) => Number(ref.split("-").at(-1)))
            : []
      ).sort((a, b) => b - a);
      for (const index of indices) attachmentOps.detach(tx, host, index, false, n.destination);
      flowOps.complete(tx, result(indices.length));
    },
  }),
  completeHandler("attach_hand_energy", ({ tx }) => attachmentOps.finishHandEnergy(tx)),
  defineHandler("attach_discard", { execute: executeAttachDiscard }),
  defineHandler("detach", { execute: executeAttachDiscard }),
  completeHandler("transfer_energy", ({ tx }) => attachmentOps.transfer(tx)),
  defineHandler("heal", {
    execute({ tx, s, seat, frame, result }, n) {
      const source = board(s.players[seat]).find((e) => top(e) === frame.sourceCards[0]);
      flowOps.complete(
        tx,
        result(
          n.target === "own_board"
            ? combatOps.healTeam(tx, n.amount)
            : source
              ? combatOps.heal(tx, n.amount, source)
              : 0,
        ),
      );
    },
  }),
  defineHandler("heal_all", {
    execute({ tx, result }) {
      combatOps.heal(tx);
      flowOps.complete(tx, result(1));
    },
  }),
  completeHandler("heal_team", ({ tx }) => combatOps.healTeam(tx)),
] as const);
