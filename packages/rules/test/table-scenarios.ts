import { expect } from "vitest";
import type {
  Action,
  CardDefinition,
  CardScript,
  Decision,
  MatchState,
  PlayerPrompt,
  SeatId,
} from "@open-poke-dojo/engine";
import { duel } from "./duel.js";

export type ScenarioGame = ReturnType<typeof duel>;

export type ScenarioStep =
  | { act: Action }
  | { handAct: (hand: (index: number) => string, game: ScenarioGame) => Action }
  | { decide: [SeatId, Decision] }
  | { promptDecide: [SeatId, (prompt: PlayerPrompt, game: ScenarioGame) => Decision] }
  | { rejected: [Action, "rejected" | "stale"] }
  | { check: (s: MatchState, game: ScenarioGame) => void };

export interface CardScenarioSpec {
  name: string;
  A: CardDefinition[];
  B: CardDefinition[];
  bench?: Partial<Record<SeatId, number[]>>;
  scripts?: CardScript[];
  granular?: boolean;
  tape?: (number[] | boolean)[];
  steps: readonly ScenarioStep[];
}

/**
 * Execute a declarative card scenario and run cold JSON restore, full turn-0
 * replay, I01-I32 invariants, and 4-observer view parity after every step.
 */
export function runCardScenario(spec: CardScenarioSpec): ScenarioGame {
  const game = duel(spec);
  game.audit();
  for (const step of spec.steps) {
    if ("act" in step) {
      game.act(step.act);
    } else if ("handAct" in step) {
      game.act(step.handAct(game.hand, game));
    } else if ("decide" in step) {
      game.decide(step.decide[0], step.decide[1]);
    } else if ("promptDecide" in step) {
      const [seat, build] = step.promptDecide;
      game.decide(seat, build(game.prompt(seat), game));
    } else if ("rejected" in step) {
      expect(game.rejected(step.rejected[0])).toBe(step.rejected[1]);
    } else {
      step.check(game.s, game);
    }
    game.settle();
    game.audit();
  }
  return game;
}
