import {
  board,
  definition,
  Energy,
  isSourceHost,
  other,
  pokemon,
  queryEffectiveAbilities,
  type CardScript,
} from "@open-poke-dojo/engine";

const family = new Set(["一对鼠", "一家鼠", "一家鼠ex"]);

const activeAtTurnEnd: NonNullable<CardScript["onHostTurnEnd"]> = ({ s, seat, host }) =>
  host === s.players[seat].active;

export const combatTriggerScripts: readonly CardScript[] = [
  {
    id: "std.end-turn-after-supporter",
    effectExecute({ ops, result }) {
      ops.flow.requireEnd(true);
      ops.flow.complete(result(1));
    },
  },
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
    id: "std.rocket-hypnosis",
    didTakeAttackDamage({ s, seat, host, target, damage }) {
      return (
        damage > 0 &&
        !!host &&
        host === target &&
        target === s.players[seat].active &&
        pokemon(s, host).name.startsWith("火箭队的")
      );
    },
    effectExecute({ s, seat, ops, result }) {
      const rival = other(seat);
      const attacker = s.players[rival].active;
      if (!attacker || attacker.id !== s.progress.strike?.user) return ops.flow.complete(result(0));
      ops.board.applyCondition(rival, { kind: "sleep" });
      ops.flow.complete(result(1));
    },
  },
  {
    id: "std.family-damage-response",
    didTakeAttackDamage: ({ s, seat, host, target, damage }) =>
      damage > 0 && host === target && target === s.players[seat].active,
    effectExecute({ s, seat, frame, ops, result }) {
      const source = frame.sourceCards[0];
      const home = board(s.players[seat]);
      const host = home.find((h) => isSourceHost(h, source));
      const attacker = board(s.players[other(seat)]).find((h) => h.id === s.progress.strike?.user);
      // The reserved response can lose its Ability to an A5 effect (e.g. Shadow Stitching).
      const live =
        host &&
        queryEffectiveAbilities(s, host).some((a) => a.script === "std.family-damage-response");
      const n =
        live && attacker ? home.filter((h) => family.has(pokemon(s, h).name)).length * 3 : 0;
      ops.flow.complete(
        result(
          n && attacker
            ? ops.board.dealEffectCounters({ seat: other(seat), id: attacker.id }, n)
            : 0,
        ),
      );
    },
  },
];
