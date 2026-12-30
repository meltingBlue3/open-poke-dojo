import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { readMatch } from "@open-poke-dojo/engine";
import { answer, permutation } from "./match.js";
import {
  attack,
  attach,
  cycle,
  evolve,
  invoke,
  outside,
  prompt,
  resume,
  select,
} from "./batch-fixture.js";
import {
  candy,
  gardevoir,
  hollow,
  lightning,
  pikarom,
  stadium,
  start,
  verify,
} from "./m41-fixture.js";

test("five released cards share one strict match: restore both private searches, then finish and replay", () => {
  let s = start(
    {
      opening: [pikarom, "cn:14338", "cn:9890", gardevoir, hollow, candy, "cn:14340"],
      bench: [1, 2, 3],
      draws: [lightning, "cn:9891", lightning, lightning],
    },
    { opening: ["cn:10415"] },
    { tape: [permutation(44), permutation(43)] },
  );
  s = cycle(attach(stadium(s, hollow), lightning));
  s = evolve(evolve(s, "cn:14340", 1, candy), "cn:9891", 2);
  for (const [slot, host] of [
    ["F0162", 1],
    ["V0017", 2],
  ] as const) {
    s = invoke(s, slot, host);
    expect(prompt(s)).toMatchObject({ kind: "select_cards", zone: "deck" });
    for (const role of outside)
      expect(readMatch(s, role, DEFAULT_RULE_SCRIPTS)).toMatchObject({
        prompt: null,
        promptMeta: null,
        players: { A: { hand: null } },
      });
    s = select(resume(s), lightning);
  }
  expect(s.players.A.vstarUsed).toBe(true);
  s = attack(attach(cycle(attach(s, lightning)), lightning), "E0769");
  expect(s.players.A.gxUsed).toBe(true);
  expect(prompt(s, "A")).toMatchObject({ kind: "prize", exact: 2 });
  s = answer(s, "A", { kind: "prize", slots: [0, 1] });
  expect(s.result).toMatchObject({ winner: "A", reason: "ordinary" });
  verify(s);
});
