import { definition, hasRuleBox, pokemon, type CardScript } from "@open-poke-dojo/engine";

const curtain: CardScript = {
  id: "rules.shaymin-flower-curtain",
  onQueryDamage({ s, seat, step, defender }) {
    if (
      step === "D6" &&
      seat !== s.current &&
      s.players[seat].bench.includes(defender) &&
      !hasRuleBox(pokemon(s, defender))
    )
      return { prevent: true };
  },
};
const bonus: CardScript = {
  id: "rules.coin-bonus",
  manualEffect({ s, seat, host }) {
    const p = s.players[seat];
    if (p.deck.length) return [{ kind: "draw_cards", count: host === p.active ? 2 : 1 }];
  },
};
const rain: CardScript = {
  id: "rules.make-it-rain",
  effectPrompt({ s, seat, prompt }) {
    return prompt.selectCards({
      seat,
      zone: "hand",
      reason: "discard_energy",
      min: 0,
      max: s.players[seat].hand.length,
      filter: (id) => {
        const d = definition(s, id);
        return d.category === "energy" && d.basic;
      },
    });
  },
  effectExecute({ seat, answer, ops, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    ops.flow.complete(
      result(ops.zones.move({ seat, from: "hand", to: "discard", cards, reveal: "public" })),
    );
  },
};

// Choose in top-to-bottom order. Both identities stay in the original private deck until
// the last answer; no card movement (or observable intermediate hand) at either prompt.
const cipher: CardScript = {
  id: "rules.ciphermaniacs-codebreaking",
  effectPrompt({ seat, frame, prompt }) {
    const first = frame.stepState?.kind === "behavior" ? frame.stepState.data.first : undefined;
    return prompt.selectCards({
      seat,
      zone: "deck",
      reason: first ? "cipher_second" : "cipher_top",
      min: 1,
      max: 1,
      revealAllToActor: true,
      filter: (id) => id !== first,
    });
  },
  effectExecute({ s, seat, frame, answer, ops, result }) {
    const deck = s.players[seat].deck;
    const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const first = deck.find((id) => id === data?.first);
    const pick = answer?.kind === "cards" ? answer.cards[0] : undefined;
    if (!pick) throw Error("a private deck selection is required");
    if (!first && deck.length > 1) return ops.flow.setStepState({ first: pick });
    const ordered = first ? [first, pick] : [pick];
    ops.zones.move({ seat, from: "deck", to: "hand", cards: ordered, reveal: "none" });
    ops.flow.shuffle(seat, "deck");
    // Return the hidden staging batch once (one hand-reference rotation), then reorder it atomically.
    ops.zones.move({
      seat,
      from: "hand",
      to: "deck",
      position: "bottom",
      cards: ordered,
      reveal: "none",
    });
    ops.zones.move({
      seat,
      from: "deck",
      to: "deck",
      position: "top",
      cards: ordered,
      reveal: "none",
    });
    ops.flow.complete(result(ordered.length));
  },
  effectValidateStepState(s, frame, data) {
    const deck = s.players[frame.controller].deck;
    return (
      Object.keys(data).length === 1 && deck.length > 1 && deck.some((id) => id === data.first)
    );
  },
};
export const gholdengoScripts: readonly CardScript[] = [curtain, bonus, rain, cipher];
