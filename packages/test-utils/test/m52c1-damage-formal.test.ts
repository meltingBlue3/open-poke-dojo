import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { lookup, queryEffectiveMaxHP, type CardDefinition } from "@open-poke-dojo/engine";
import { definition } from "../../cards/src/package/definition.js";
import { currentPrompt, opening } from "../src/index.js";
import { active, answer, attach, attack, config, cycle, pass, use } from "./scenarios.js";
import { checkState } from "./dsl-composability-fixture.js";

function formal(a: string[], b: string[]) {
  const c = config(a, b);
  c.rules.granular = false;
  for (const id of ["GC-001821", "GC-001835"]) {
    const raw = JSON.parse(
      readFileSync(
        new URL("../../../content/source/cards/" + id + ".json", import.meta.url),
        "utf8",
      ),
    ) as {
      prints: { printId: string }[];
      revisions: { definition: CardDefinition }[];
    };
    const d = definition.parse(raw.revisions[0]!.definition);
    c.content.definitions[d.gameplayId] = d;
    for (const { printId } of raw.prints)
      c.content.prints[printId] = { printId, gameplayId: d.gameplayId };
  }
  return c;
}

test("formal GC-001835 print responds to opponent attack damage on Psychic Active", () => {
  let s = opening(formal(["cn:16275", "cn:5237"], ["cn:31030"]));
  s = checkState(attach(s, "cn:5237"));
  s = checkState(pass(s));
  s = checkState(attack(s, "early"));
  expect(active(s, "B").damageCounters).toBe(2);
  expect(active(s, "A").damageCounters).toBe(1);
});

test("formal GC-001821 metallic skin and trap bite combine without overriding the attack damage", () => {
  let s = opening(formal(["cn:5214", "cn:8", "cn:8"], ["cn:31030"]));
  expect(queryEffectiveMaxHP(s, active(s))).toBe(200);
  s = checkState(attach(s, "cn:8"));
  expect(queryEffectiveMaxHP(s, active(s))).toBe(220);
  s = checkState(cycle(s));
  s = checkState(attach(s, "cn:8"));
  expect(queryEffectiveMaxHP(s, active(s))).toBe(240);
  s = checkState(attack(s, "E4413"));
  expect(active(s, "B").damageCounters).toBe(6);
  s = checkState(attack(s, "lethal"));
  expect(active(s, "B").damageCounters).toBe(18);
  expect(s.modifiers.some((m) => m.kind === "retaliate_counters")).toBe(false);
});

test("formal GC-001821 max HP decreases immediately when Metal Energy is detached", () => {
  const cfg = formal(["cn:5214", "cn:8"], ["cn:31030", "cn:30016"]);
  const item = lookup(cfg.content, "cn:30016");
  if (item.category !== "trainer") throw Error("fixture");
  item.effect = [{ kind: "discard_attached_energy", target: "opponent_active", count: 1 }];
  let s = opening(cfg);
  s = checkState(attach(s, "cn:8"));
  expect(queryEffectiveMaxHP(s, active(s, "A"))).toBe(220);
  s = checkState(pass(s));
  s = checkState(use(s));
  const energy = currentPrompt(s).candidates?.find((c) => c.print === "cn:8")?.searchRef;
  expect(energy).toBeDefined();
  s = checkState(answer(s, { kind: "select_cards", cards: [energy!] }));
  expect(queryEffectiveMaxHP(s, active(s, "A"))).toBe(200);
});
