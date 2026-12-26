import { attachmentOps, combatOps, flowOps } from "../operations.js";
import { movableBasicEnergy } from "../../choices/filters.js";
import { targetPrompt } from "../../choices/target.js";
import { top } from "../../state/queries.js";
import { defineHandler } from "./types.js";
import { cardPrompt } from "./shared.js";

export const moveBasicEnergy = defineHandler("move_basic_energy", {
  prompt({ s, frame, seat, generation, base }, n) {
    const eligible = movableBasicEnergy(s, seat, n.attribute);
    if (!eligible.length) return null;
    const state = frame.stepState;
    if (state?.kind === "move_basic_energy") {
      const source = eligible.find((e) => e.card === state.movingEnergy);
      if (!source) return null;
      const prompt = targetPrompt(s, seat, generation, seat, "energy_move_target");
      return { ...prompt, options: prompt.options.filter((_, i) => i !== source.host) };
    }
    const candidates = eligible.map((a, i) => ({
      searchRef: ["move-energy", seat, generation, i].join("-"),
      print: s.instances[a.card]!.printId,
      owner: seat,
      host: a.host,
    }));
    return cardPrompt(
      base,
      "attachment",
      n.kind,
      candidates.map((c) => c.searchRef),
      1,
      { candidates },
    );
  },
  execute({ tx, s, seat, prompt, answer: d, result }, n) {
    if (d?.kind === "select_cards") {
      const card = movableBasicEnergy(s, seat, n.attribute)[prompt!.options.indexOf(d.cards[0]!)]!
        .card;
      attachmentOps.selectMovingEnergy(tx, card);
    } else if (d?.kind === "select_target") {
      flowOps.complete(
        tx,
        result(
          1,
          attachmentOps.moveBasicEnergy(tx, Number(d.target.split("-").at(-1)), n.attribute),
        ),
      );
    } else flowOps.complete(tx, result(0));
  },
  validateStepState(s, frame, n) {
    const state = frame.stepState;
    return (
      state?.kind === "move_basic_energy" &&
      movableBasicEnergy(s, frame.controller, n.attribute).some(
        (a) => a.card === state.movingEnergy,
      )
    );
  },
});

export const healBench = defineHandler("heal_bench", {
  prompt({ s, seat, generation, base }, n) {
    const bench = s.players[seat].bench;
    const count = Math.min(bench.length, n.count);
    if (!count) return null;
    const candidates = bench.map((host, i) => ({
      searchRef: ["bench", seat, generation, i].join("-"),
      print: s.instances[top(host)]!.printId,
      owner: seat,
      host: i + 1,
    }));
    return cardPrompt(
      base,
      "bench",
      "heal_bench",
      candidates.map((c) => c.searchRef),
      count,
      { candidates },
    );
  },
  execute({ tx, answer: d, result }) {
    const indices =
      d?.kind === "select_cards" ? d.cards.map((ref) => Number(ref.split("-").at(-1))) : [];
    const healed = combatOps.healBench(tx, indices);
    flowOps.complete(tx, result(healed, { blocked: healed < indices.length }));
  },
});
