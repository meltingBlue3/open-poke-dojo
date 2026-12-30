import { expect, it } from "vitest";
import {
  scriptId,
  Energy,
  queryEffectiveAbilities,
  type Action,
  type CardDefinition,
  type EnergyAttributeCode,
} from "@open-poke-dojo/engine";
import { basic, identity, slot } from "./duel.js";
import {
  attach,
  G,
  L,
  check,
  dummy,
  hit,
  host,
  pass,
  pick,
  play,
  prompt,
  source,
  testGame,
} from "./m71-fixture.js";
import { equip, evolve, field, paired, secret, item, pad } from "./m710-fixture.js";
import { rulesPosition } from "../src/index.js";

const fire = source("GC-001551"),
  peach = source("GC-001559"),
  ting = source("GC-001433"),
  teal = source("GC-001549");
const mochi = source("GC-001578"),
  tower = source("GC-001704");
const triple = (type: EnergyAttributeCode): CardDefinition => ({
  ...identity("Test triple " + type),
  category: "energy",
  basic: false,
  energyProfile: { units: [[type], [type], [type]] },
});
const fireEnergy = triple(Energy.Fire),
  darkEnergy = triple(Energy.Darkness),
  fightEnergy = triple(Energy.Fighting);
const chain = (target: number): Action => ({ kind: "ability", slot: "F0102", target });
const dance = (target: number): Action => ({ kind: "ability", slot: "F0040", target });
const attacker = basic("Dark attacker", {
  hp: 500,
  attribute: Energy.Darkness,
  attacks: [{ id: "dark-hit", name: "Dark hit", cost: [], damage: 50 }],
});

it("Binding Chains filters to other Darkness Pokémon, poisons the incoming active, shares quota, and buffs Poisoned Mochi", () => {
  const g = paired((swap) => ({
    A: [...pad([dummy, peach, peach, attacker, mochi, G, L], 13), ...secret(swap)],
    bench: { A: [1, 2, 3] },
    steps: [
      equip(mochi, 3),
      { act: chain(1) },
      prompt((p, g) => {
        expect(p.options).toHaveLength(1);
        const option = String(p.options[0]);
        expect(option.endsWith("-3")).toBe(true);
        expect(g.s.players.A.active!.conditions.poison).toBeNull();
        return { kind: "select_target", target: option };
      }),
      check((s, g) => {
        expect(s.players.A.active!.layers[0]!.card).toBe("A:3");
        expect(s.players.A.active!.conditions.poison).not.toBeNull();
        expect(s.players.A.bench[2]!.conditions.poison).toBeNull();
        expect(g.actions()).not.toContainEqual(chain(1));
        expect(g.actions()).not.toContainEqual(chain(2));
        expect(g.rejected(chain(2))).toBe("rejected");
      }),
      hit("dark-hit"),
    ],
  }));
  expect(g.s.players.B.active!.damageCounters).toBe(9);
});

it("Binding Chains is not actionable with only another Pecharunt or a non-Darkness bench", () => {
  testGame([peach, peach, dummy], [{ rejected: [chain(0), "rejected"] }], {
    bench: { A: [1, 2] },
  });
});

it("Pecharunt ex's prize-scaled attack starts at zero, not sixty", () => {
  const g = testGame([peach, darkEnergy], [attach(darkEnergy), hit("E0335")]);
  expect(g.s.players.B.active!.damageCounters).toBe(0);
});

it.each([false, true])(
  "Dynamic Blaze does 140 vs Basic / 280 vs evolved, discarding all only on latter: %s",
  (evolved) => {
    const evolvedTarget = basic("Evolved target", {
      basic: false,
      stage: "stage1",
      evolvesFrom: dummy.name,
      hp: 550,
    });
    const g = testGame(
      [fire, fireEnergy, mochi],
      [
        equip(mochi),
        attach(fireEnergy),
        pass,
        ...(evolved ? [pass, pass, evolve(evolvedTarget)] : []),
        pass,
        hit("E0289"),
      ],
      { B: [dummy, evolvedTarget] },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(evolved ? 28 : 14);
    expect(g.s.players.A.active!.attachments.map((a) => a.role)).toEqual(
      evolved ? ["pokemon_tool"] : ["pokemon_tool", "special_energy"],
    );
  },
);

it("Wrathful Hearth reads its own real damage counters", () => {
  const g = testGame([fire, fireEnergy], [attach(fireEnergy), pass, hit("hit"), hit("E0293")]);
  expect(g.s.players.A.active!.damageCounters).toBe(1);
  expect(g.s.players.B.active!.damageCounters).toBe(2);
});

const probe = slot("probe.m711-suppression");
const marked = (name: string, ruleTags: CardDefinition["ruleTags"] = []) =>
  basic(name, { hp: 600, attribute: Energy.Psychic, abilities: [probe], ruleTags });
const affected = marked("Damaged non-ex"),
  pristine = marked("Pristine non-ex"),
  ex = marked("Damaged ex", ["ex"]);
const swap = item("Switch self", { kind: "switch_active", side: "self", target: "bench" });
const scripts = [{ id: scriptId(probe.script)! }];

it("Cursed Land suppresses only damaged opposing non-ex, and instantly restores after leaving Active", () => {
  const abilities = (expected: number[]) =>
    check((s, g) => {
      const pos = rulesPosition(s, g.scripts);
      const p = s.players.B;
      expect([p.active!, ...p.bench].map((h) => queryEffectiveAbilities(pos, h).length)).toEqual(
        expected,
      );
    });
  const g = testGame(
    [ting, dummy, fightEnergy, swap],
    [
      attach(fightEnergy),
      abilities([1, 1, 1]),
      hit("E0453"),
      { decide: ["A", { kind: "allocate_counters", allocations: [0, 2] }] },
      abilities([0, 1, 1]),
      pass,
      play(swap),
      host(),
      abilities([1, 1, 1]),
    ],
    { B: [affected, pristine, ex], bench: { A: [1], B: [1, 2] }, scripts },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(15);
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(0);
  expect(g.s.players.B.bench[1]!.damageCounters).toBe(2);
});

it("Cursed Land can choose one non-ex bench target for two indivisible counters", () => {
  const g = testGame(
    [ting, fightEnergy],
    [
      attach(fightEnergy),
      hit("E0453"),
      { decide: ["A", { kind: "allocate_counters", allocations: [2] }] },
      check((s, g) =>
        expect(
          queryEffectiveAbilities(rulesPosition(s, g.scripts), s.players.B.bench[0]!),
        ).toHaveLength(0),
      ),
    ],
    { B: [dummy, affected], bench: { B: [1] }, scripts },
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(2);
});

it("Iron Thorns-style Initialization disables non-Future ex abilities; Watchtower does not disable non-Colorless ex", () => {
  const thorns = basic("Iron Thorns ex rule probe", {
    hp: 600,
    ruleTags: ["ex", "future"],
    attribute: Energy.Lightning,
    abilities: [slot("suppress_box")],
  });
  const c = (expected: number) =>
    check((s, g) =>
      expect(
        queryEffectiveAbilities(rulesPosition(s, g.scripts), s.players.A.active!),
      ).toHaveLength(expected),
    );
  testGame([peach, attacker], [c(0), { rejected: [chain(0), "rejected"] }], {
    B: [thorns],
    bench: { A: [1] },
    scripts,
  });
  testGame(
    [teal, tower, source("GC-001784")],
    [c(1), field(tower), c(1), { act: dance(0) }, pick()],
  );
});
