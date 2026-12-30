import { rulesPosition } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { queryEffectiveBenchLimit } from "@open-poke-dojo/engine";
import { active, attach, attack, evolve, pass, prompt, prints, actions } from "./batch-fixture.js";
import { answer, hand } from "./match.js";
import {
  candy,
  dreepy,
  hollow,
  psychic,
  tera,
  start,
  stadium,
  place,
  verify,
  historical,
} from "./m41-fixture.js";

const replacement = "cn:12935";
const basics = ["cn:17471", "cn:17537", "cn:19959", "cn:16223", "cn:10415"];
const slots = [1, 2, 3, 4, 5];
const extras = ["cn:17471", "cn:17537", "cn:16223"];
function expanding(stadiumPrint: string) {
  return {
    opening: [dreepy, ...basics, stadiumPrint],
    bench: slots,
    draws: [candy, tera, ...extras, "cn:19959"],
  };
}
function prepareA(
  rival: Parameters<typeof start>[1],
  rivalTurn: (s: ReturnType<typeof start>, i: number) => ReturnType<typeof start> = (s) => s,
) {
  let s = stadium(start(expanding(hollow), rival), hollow);
  expect(queryEffectiveBenchLimit(rulesPosition(s), "A")).toBe(5);
  for (let i = 1; i <= 4; i++) {
    s = pass(rivalTurn(pass(s), i));
    if (i === 1) {
      s = evolve(s, tera, 0, candy);
      expect(queryEffectiveBenchLimit(rulesPosition(s), "A")).toBe(8);
    } else {
      s = place(s, extras[i - 2]!);
      expect(s.players.A.bench).toHaveLength(i + 4);
    }
  }
  return s;
}
const ordinary = {
  opening: ["cn:10415", dreepy, ...basics.slice(0, 4), replacement],
  bench: slots,
  draws: ["cn:17471"],
};

test("M4.1 only the board with Tera can bench Pokémon 6 through 8; the ninth is illegal", () => {
  let s = prepareA(ordinary, (state) => {
    expect(queryEffectiveBenchLimit(rulesPosition(state), "B")).toBe(5);
    expect(actions(state).some((a) => a.kind === "play")).toBe(false);
    return state;
  });
  s = pass(pass(s));
  expect(s.players.A.bench).toHaveLength(8);
  expect(actions(s).some((a) => a.kind === "play" && a.card === hand(s, "A", "cn:19959"))).toBe(
    false,
  );
  verify(s);
});

test("M4.1 replacing the Stadium shrinks the expanded board to five via the normal overflow prompt", () => {
  let s = stadium(pass(prepareA(ordinary)), replacement);
  expect(prompt(s, "A")).toMatchObject({ kind: "overflow", exact: 3 });
  s = answer(s, "A", { kind: "overflow", indices: [0, 5, 7] });
  expect(s.players.A.bench).toHaveLength(5);
  expect(prints(s, s.players.A.discard)).toContain(hollow);
  verify(s);
});

test("M4.1 losing the only Tera through knockout triggers overflow during the checkpoint", () => {
  // Zacian V has a 230-damage attack. Force two strikes with its printed cooldown.
  const steel = "cn:12658";
  const rival = { opening: ["cn:4491", steel, steel, steel], draws: [steel, steel] };
  let s = prepareA(rival, (state, i) => {
    if (i <= 3) return attach(state, steel);
    return state;
  });
  s = attack(pass(s), "E0357");
  expect(active(s).damageCounters).toBe(23);
  s = pass(pass(s)); // B cooldown turn, then A
  s = attack(pass(s), "E0357");
  expect(prompt(s, "A")).toMatchObject({ kind: "overflow", exact: 3 });
  expect(queryEffectiveBenchLimit(rulesPosition(s), "A")).toBe(5);
  s = answer(s, "A", { kind: "overflow", indices: [0, 5, 7] });
  expect(s.players.A.bench).toHaveLength(5);
  expect(s.stadium).not.toBeNull();
  verify(s);
});

test("M4.1 two expanded boards discard in outgoing expansive Stadium owner order", () => {
  // No legacy stadiumRule=expand is authored. Both players legally expand.
  let s = prepareA(expanding(replacement), (state, i) => {
    if (i === 2) return evolve(state, tera, 0, candy);
    if (i >= 3) return place(state, extras[i - 3]!);
    return state;
  });
  // B draws the third additional basic one turn later than A.
  s = place(pass(s), extras[2]!);
  expect(s.players.A.bench).toHaveLength(8);
  expect(s.players.B.bench).toHaveLength(8);
  expect(s.stadium?.owner).toBe("A");
  s = stadium(s, replacement);
  expect(s.pendingOverflows.map((t) => t.seat)).toEqual(["A", "B"]);
  expect(prompt(s, "A")).toMatchObject({ kind: "overflow", exact: 3 });
  s = answer(s, "A", { kind: "overflow", indices: [0, 5, 7] });
  s = answer(s, "B", { kind: "overflow", indices: [0, 5, 7] });
  expect([s.players.A.bench.length, s.players.B.bench.length]).toEqual([5, 5]);
  verify(s);
});

test("M4.1 explicit Stadium removal through an attack shrinks the Tera board to five", () => {
  let s = prepareA({ opening: ["cn:10687", psychic, psychic, psychic, psychic] }, (state, i) =>
    i <= 4 ? attach(state, psychic) : state,
  );
  s = attack(pass(s), "E1126");
  expect(prompt(s)).toMatchObject({ kind: "choose_option" });
  s = answer(s, "B", { kind: "choose_option", option: 1 });
  expect(s.stadium).toBeNull();
  expect(prompt(s, "A")).toMatchObject({ kind: "overflow", exact: 3 });
  s = answer(s, "A", { kind: "overflow", indices: [0, 5, 7] });
  expect(s.players.A.bench).toHaveLength(5);
  verify(s);
});

test("M4.3 a neutral Stadium replaced by a shrinking Stadium still starts with the incoming owner", () => {
  const seat = (print: string) => ({ opening: [dreepy, ...basics, print], bench: slots });
  let s = start(seat(replacement), seat("cn:11005"), {
    extraFixtures: (c) => historical(c, "cn:11005"),
  });
  s = stadium(pass(stadium(s, replacement)), "cn:11005");
  expect(s.pendingOverflows.map((t) => t.seat)).toEqual(["B", "A"]);
  s = answer(s, "B", { kind: "overflow", indices: [1] });
  s = answer(s, "A", { kind: "overflow", indices: [2] });
  verify(s);
});
