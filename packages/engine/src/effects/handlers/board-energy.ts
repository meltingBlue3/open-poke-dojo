import { movableBasicEnergy } from "../../choices/filters.js";
import { targetPrompt } from "../../choices/target.js";
import { top } from "../../state/queries.js";
import type { EffectHandler } from "./types.js";

export const moveBasicEnergy: EffectHandler<"move_basic_energy"> = {
  kind: "move_basic_energy",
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
    return {
      ...base,
      kind: "select_cards",
      zone: "attachment",
      filterDesc: n.kind,
      exact: 1,
      min: 1,
      max: 1,
      candidates,
      options: candidates.map((c) => c.searchRef),
    };
  },
  execute({ m, s, seat, prompt, answer: d, result }, n) {
    if (d?.kind === "select_cards") {
      const card = movableBasicEnergy(s, seat, n.attribute)[prompt!.options.indexOf(d.cards[0]!)]!
        .card;
      m.selectMovingEnergy(card);
    } else if (d?.kind === "select_target") {
      m.complete(result(1, m.moveBasicEnergy(Number(d.target.split("-").at(-1)), n.attribute)));
    } else m.complete(result(0));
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
};

export const healBench: EffectHandler<"heal_bench"> = {
  kind: "heal_bench",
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
    return {
      ...base,
      kind: "select_cards",
      zone: "bench",
      filterDesc: "heal_bench",
      candidates,
      options: candidates.map((x) => x.searchRef),
      min: count,
      exact: count,
      max: count,
    };
  },
  execute({ m, answer: d, result }) {
    if (d?.kind === "select_cards")
      m.healBench(d.cards.map((ref) => Number(ref.split("-").at(-1))));
    m.complete(result(d?.kind === "select_cards" ? d.cards.length : 0));
  },
};
