import { board, definition, Energy, pokemon, type CardScript } from "@open-poke-dojo/engine";

const activeAtTurnEnd: NonNullable<CardScript["onHostTurnEnd"]> = ({ s, seat, host }) =>
  host === s.players[seat].active;

export const waveFourScripts: readonly CardScript[] = [
  {
    id: "w4.calamitous-snowy-mountain",
    didAttachFromHand({ s, target, trigger }) {
      const form = pokemon(s, target);
      if (!form.basic || form.attribute === Energy.Water) return;
      if (target.attachments.some((a) => a.card === trigger.card && a.role.endsWith("energy")))
        return { kind: "host_counters", count: 2, source: "trainer" };
    },
  },
  {
    id: "w4.rika",
    canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0,
    effectPrompt({ s, seat, prompt }) {
      const top = s.players[seat].deck.slice(0, 4);
      return prompt.selectCards({
        seat,
        zone: "deck",
        max: 2,
        filter: (card) => top.includes(card),
        reason: "look_top",
      });
    },
    effectExecute({ s, seat, answer, ops, result }) {
      const cards = answer?.kind === "cards" ? answer.cards : [];
      const rest = s.players[seat].deck.slice(0, 4).filter((card) => !cards.includes(card));
      const count = ops.zones.move({ seat, from: "deck", to: "hand", cards, reveal: "none" });
      if (rest.length)
        ops.zones.move({
          seat,
          from: "deck",
          to: "deck",
          position: "shuffle_bottom",
          cards: rest,
          reveal: "none",
        });
      ops.flow.complete(result(count));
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
  {
    id: "w4.mist-energy",
    onQueryAttackEffectProtection: ({ host, target }) => host === target,
  },
  {
    id: "w4.legacy-energy",
    wouldKnockOut: ({ s, host, target, seat, victim, byAttackDamage }) =>
      host === target && byAttackDamage && seat === victim && seat !== s.current
        ? { prizeDelta: -1, oncePerMatch: true }
        : undefined,
  },
  {
    id: "w4.vengeful-punch",
    onHostKnockout: () => true,
    effectExecute({ s, ops, result }) {
      const attacker = board(s.players[s.current]).find((e) => e.id === s.progress.strike?.user);
      const count = attacker
        ? ops.board.dealEffectCounters({ seat: s.current, id: attacker.id }, 4)
        : 0;
      ops.flow.complete(result(count));
    },
  },
  {
    id: "w4.cursed-duster",
    onHostKnockout: () => true,
    effectPrompt({ s, prompt }) {
      // Only the hand size is known to the chooser. The engine maps the chosen back to a card.
      const values = Array.from({ length: s.players[s.current].hand.length }, (_, i) => i);
      return prompt.choose({ values, reason: "blind_hand" });
    },
    effectExecute({ answer, ops, result }) {
      const count = answer?.kind === "option" ? ops.zones.discardBlindHandCard(answer.option) : 0;
      ops.flow.complete(result(count));
    },
  },
  {
    id: "w4.leftovers",
    onHostTurnEnd: activeAtTurnEnd,
    effectExecute({ frame, seat, ops, result }) {
      ops.flow.complete(result(ops.board.heal({ seat, id: frame.iterationTarget! }, 20)));
    },
  },
  {
    id: "w4.powerglass",
    onHostTurnEnd: activeAtTurnEnd,
    effectPrompt({ seat, s, prompt }) {
      return prompt.selectCards({
        seat,
        zone: "discard",
        min: 0,
        max: 1,
        reason: "attach_energy",
        filter: (card) => {
          const d = definition(s, card);
          return d.category === "energy" && d.basic;
        },
      });
    },
    effectExecute({ seat, frame, answer, ops, result }) {
      const card = answer?.kind === "cards" && answer.cards[0];
      const count = card
        ? ops.board.attach({ seat, id: frame.iterationTarget! }, card, "discard")
        : 0;
      ops.flow.complete(result(count));
    },
  },
  {
    id: "w4.rocket-watchtower",
    onQuerySuppression: ({ s, target }) => pokemon(s, target).attribute === Energy.Colorless,
  },
];
