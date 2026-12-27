import { type CardScript } from "@open-poke-dojo/engine";
import { integer, parameters } from "./parameters.js";

const healSelected: CardScript = {
  id: "std.heal-selected-pokemon",
  validateParams: parameters({
    amount: (n) => integer(10, 990)(n) && Number(n) % 10 === 0,
    benchOnly: (n) => typeof n === "boolean",
  }),
  effectPrompt: ({ seat, prompt }, p) =>
    prompt.selectEntities({
      seat,
      zone: p?.benchOnly ? "bench" : "board",
      reason: "heal",
      filter: (h) => h.damageCounters > 0,
    }),
  effectExecute({ seat, ops, answer, result }, p) {
    ops.flow.complete(
      result(
        answer?.kind === "entity"
          ? ops.board.heal({ seat, id: answer.entity }, Number(p?.amount))
          : 0,
      ),
    );
  },
};

export const boardTargetedHealingScripts: readonly CardScript[] = [healSelected];
