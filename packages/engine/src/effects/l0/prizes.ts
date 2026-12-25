import { CombatMutation } from "./combat.js";
import { prizeOpportunity, Unresolved, dreamCandidates } from "../../modifiers/rules.js";
import { isBasic, type SeatId } from "../../domain/content.js";
import { shuffle } from "../../random/index.js";
import type { MatchResult } from "../../state/model.js";
import { definition, board, remainingPrizes } from "../../state/queries.js";
import type { VictoryFacts } from "../../checkpoints/victory.js";
import { canAttachEnergy, queryEffectiveBenchLimit } from "../../modifiers/index.js";

export abstract class PrizeMutation extends CombatMutation {
  capPrizes() {
    const s = this.s;
    delete s.progress.attackPrizeBonus;
    const remaining = {
      A: remainingPrizes(s.players.A),
      B: remainingPrizes(s.players.B),
    };
    s.pendingPrizes = s.pendingPrizes.filter((due) => {
      if (remaining[due.seat] > 0) {
        remaining[due.seat]--;
        return true;
      }
      s.events.push({ type: "prizeCapped", ...due });
      return false;
    });
  }

  prize(seat: SeatId, slot: number) {
    const s = this.s,
      p = s.players[seat],
      item = p.prizes[slot]!,
      card = item.card!;
    s.progress.concealed = {
      seat,
      ...(s.progress.concealed?.faceUp ? { faceUp: s.progress.concealed.faceUp } : {}),
      slots: [...(s.progress.concealed?.slots ?? []), slot],
      handCount: s.progress.concealed?.handCount ?? p.hand.length,
    };
    if (item.faceUp) {
      const past = s.progress.concealed.faceUp ?? [];
      s.progress.concealed.faceUp = [...past, { slot, card }];
    }
    delete item.faceUp;
    item.card = null;
    const { knockoutId } = s.pendingPrizes.shift()!;
    if (s.events[knockoutId]?.type === "bonusPrize")
      s.progress.bonusDepth = (s.progress.bonusDepth ?? 0) + 1;
    const place = s.progress.bonusDepth ? "unshift" : "push";
    s.staging[place]({
      owner: seat,
      slot,
      card,
      purpose: "prize_h_window",
      frameId: null,
      disposal: "hand",
    });
    this.window("H");

    s.events.push({ type: "prize", knockoutId, seat, slot, card });
  }

  prizeWindow(index?: number, dream = false) {
    const s = this.s;
    while (s.staging.length) {
      const child = !!s.progress.bonusDepth;
      const batch = child ? s.staging.slice(0, 1) : s.staging;
      const finishChild = () => {
        if (child && !--s.progress.bonusDepth!) delete s.progress.bonusDepth;
      };
      const seat = s.staging[0]!.owner,
        p = s.players[seat],
        room = p.bench.length < queryEffectiveBenchLimit(s, seat);
      if (dream) {
        this.resolveDreamPrize(seat, room, index);
        finishChild();
        dream = false;
        index = undefined;
        continue;
      }
      if (index === undefined && room && batch.some((x) => prizeOpportunity(s, x.card))) {
        this.request({ kind: "h" });
        return true;
      }
      const item = s.staging.splice(index ? index - 1 : 0, 1)[0]!,
        effect = prizeOpportunity(s, item.card);
      if (!index || effect !== "dream") finishChild();
      if (!index || !effect || !room) p.hand.push(item.card);
      else if (effect === "dream") {
        s.staging.unshift(item);
        this.request({ kind: "dream" });
        return true;
      } else {
        if (effect === "coin" && !p.prizes.some((x) => x.card))
          throw new Unresolved("bonus coin without prizes");
        delete s.progress.concealed;
        this.placeOnBench(seat, item.card);
        if ((effect === "bonus" || this.flip("bonus-prize")) && p.prizes.some((x) => x.card)) {
          const due = { seat, knockoutId: s.events.length };
          s.events.push({ type: "bonusPrize", ...due });
          s.pendingPrizes.unshift(due);
          this.capPrizes();
          this.ask("prize", [seat]);
          return true;
        }
      }
      index = undefined;
    }
    delete s.progress.concealed;
    return false;
  }

  private resolveDreamPrize(seat: SeatId, room: boolean, index?: number) {
    const s = this.s,
      p = s.players[seat];
    if (index && room) {
      const id = dreamCandidates(s, seat)[index - 1]!;
      p.deck.splice(p.deck.indexOf(id), 1);
      this.placeOnBench(seat, id);
    }
    delete s.progress.concealed;
    this.shuffleDeck(seat);
    this.send([s.staging.shift()!.card]);
  }

  flipPrize(slot: number) {
    const item = this.s.players[this.effectSeat].prizes[slot]!;
    if (!item.card || item.faceUp) throw Error("expected a face-down prize");
    item.faceUp = true;
    this.s.events.push({ type: "prizeFaceUp", seat: this.effectSeat, slot, card: item.card });
    this.reveal([item.card]);
    return item.card;
  }

  markBurstPrize(slot: number) {
    const s = this.s,
      p = s.players[this.effectSeat],
      item = p.prizes[slot]!,
      card = item.card!;
    if (!item.faceUp) s.events.push({ type: "prizeFaceUp", seat: this.effectSeat, slot, card });
    item.faceUp = true;
    this.reveal([card]);
    const f = s.stack.at(-1)!;
    f.stepState = { kind: "discard_prize_attach_energy", burstPrize: card };
    if (board(p).some((host) => canAttachEnergy(s, host, definition(s, card), "discard")))
      return true;
    this.finishBurstPrize();
    return false;
  }

  finishBurstPrize(target?: number) {
    const s = this.s,
      p = s.players[this.effectSeat],
      f = s.stack.at(-1)!;
    if (f.stepState?.kind !== "discard_prize_attach_energy") throw Error("missing burst prize");
    const card = f.stepState.burstPrize;
    delete f.stepState;
    const slot = p.prizes.find((x) => x.card === card)!;
    s.events.push({ type: "prizeDiscarded", seat: this.effectSeat, slot: slot.slot, card });
    slot.card = null;
    delete slot.faceUp;
    if (target === undefined) this.send([card]);
    else this.bind(card, board(p)[target]!, "prizes");
  }

  exchangePrize(index: number) {
    const s = this.s,
      seat = this.effectSeat,
      p = s.players[seat],
      frame = s.stack.at(-1)!;
    const slots = p.prizes.filter((x) => x.card);
    const staged = s.staging.find(
      (x) => x.purpose === "in_use_trainer" && x.frameId === frame.frameId,
    );
    if (!staged || frame.sourceCards.length !== 1 || frame.stepIndex !== frame.nodes.length - 1)
      throw new Unresolved("prize exchange requires a single staged source");
    const slot = slots[index],
      card = slot?.card;
    if (slot && card) {
      if (!isBasic(definition(s, card))) throw Error("invalid Prize selection");
      this.reveal([card]);
      s.staging.splice(s.staging.indexOf(staged), 1);
      slot.card = staged.card;
      p.hand.push(card);
    }
    const cards = slots.map((x) => x.card!);
    const randomIndex = s.random.records.length;
    s.random = shuffle(s.random, "shuffle-prizes-" + seat, slots.length);
    const order = s.random.records[randomIndex]!.result as number[];
    slots.forEach((x, i) => {
      delete x.faceUp;
      x.card = cards[order[i]!]!;
    });
    // Only the reveal above is public. The permutation and replacement slot are verifier evidence.
    s.events.push({
      type: "prizesShuffled",
      seat,
      slots: slots.map((x) => x.slot),
      randomIndex,
      ...(slot && card ? { exchange: { slot: slot.slot, card, source: staged.card } } : {}),
    });
  }

  swapPrizes(i: number, j: number) {
    const s = this.s,
      seat = this.effectSeat,
      p = s.players[seat];
    if (!p.prizes[i]?.card || !p.prizes[j]?.card) return;
    const a = p.prizes[i]!,
      b = p.prizes[j]!;
    this.reveal([a.card!]);
    [a.card, b.card] = [b.card, a.card];
    const faceA = a.faceUp,
      faceB = b.faceUp;
    delete a.faceUp;
    delete b.faceUp;
    if (faceA) b.faceUp = true;
    if (faceB) a.faceUp = true;
    s.events.push({ type: "prizeSwap", seat, i, j });
  }

  resetPrizes(restore: boolean) {
    const s = this.s,
      seat = this.effectSeat,
      p = s.players[seat];
    if (restore) {
      const reset = s.progress.reset;
      if (reset) {
        p.prizes = reset.cards.map((card, slot) => ({
          card,
          slot,
          ...(p.prizes[slot]?.faceUp ? { faceUp: true as const } : {}),
        }));
        delete s.progress.reset;
      }
    } else if (p.prizes.every((x) => x.card)) {
      s.progress.reset = { seat, cards: p.prizes.map((x) => x.card!) };
      for (const x of p.prizes) x.card = null;
    }
  }

  victory(facts: VictoryFacts) {
    this.window("V");
    this.s.events.push({ type: "victory", facts });
  }

  end(result: MatchResult) {
    this.s.result = result;
    this.s.next = { type: "ended" };
    this.s.window = "ended";
    this.s.events.push({ type: "result", result });
  }
}
