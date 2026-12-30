import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { buildPackage } from "@open-poke-dojo/cards";
import { findScriptResolutionErrors, createMatch } from "@open-poke-dojo/engine";
import { materialize, validateDeckForFormat, summarizeDeck } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { sha256 } from "../src/hash.js";
import { pred, expr, staticMod } from "../src/card-expr-builders.js";
import {
  staticAuraAbility,
  scalingDamageAttack,
  staticStadiumCard,
} from "../src/card-templates.js";
import {
  authored,
  encoded,
  packageM41,
  format,
  profile,
  hollow,
  gardevoir,
  pikarom,
  psychic,
  dreepy,
  roster,
} from "./m41-fixture.js";

test("M4.1 ships all three exact SQLite prints in a separate, deterministic practice profile", () => {
  expect(buildPackage(authored.body, sha256)).toEqual(encoded);
  expect(packageM41.formats).toContain(format);
  for (const [id, name, product, number] of [
    [hollow, "零之大空洞", "CSV9C", "207/208"],
    [gardevoir, "光辉沙奈朵", "CS5aC", "046/127"],
    [pikarom, "皮卡丘&捷克罗姆GX", "CSM2aC", "054/150"],
  ] as const) {
    expect(profile.catalog[id]).toMatchObject({ name, setCode: product, collectorNumber: number });
    const standard = packageM41.profiles.standard!.content;
    if (id === hollow) {
      // M7.15.2 admits the H-mark primary print to Standard alongside the M4 practice profile.
      expect(standard.prints[id]).toMatchObject({ printId: hollow, gameplayId: "GC-001640" });
      expect(standard.definitions["GC-001640"]).toEqual(profile.content.definitions["GC-001640"]);
    } else {
      expect(standard.prints[id]).toBeUndefined();
    }
  }
  expect(findScriptResolutionErrors(profile.content, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  expect(auditContentBundle(profile.content, profile.catalog, [], profile.rules)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
});

test("M4.1 Stadium and Radiant definitions exactly match the validated M2.3 builders", () => {
  const d = profile.content.definitions["GC-001640"]!;
  expect(d).toEqual(
    staticStadiumCard({
      gameplayId: "GC-001640",
      definitionId: "GC-001640.v1",
      name: "零之大空洞",
      staticModifiers: [
        staticMod.benchLimit({
          limit: 8,
          scope: "both_boards",
          requiresOwnBoardMatch: pred.hasTrait("tera"),
        }),
      ],
    }),
  );
  const mon = profile.content.definitions["GC-001337"]!;
  if (mon.category !== "pokemon") throw Error("expected Pokémon");
  expect(mon).toMatchObject({
    hp: 130,
    attribute: 5,
    retreat: 2,
    weakness: { attribute: 8, factor: 2 },
  });
  expect(mon.abilities[0]).toEqual(
    staticAuraAbility({
      id: "F0690",
      name: "慈爱帘幕",
      staticModifiers: [
        staticMod.damageIn({
          delta: -20,
          scope: "own_board",
          nonStacking: true,
          opponentAttackOnly: true,
          attacker: pred.any(
            pred.hasTrait("V"),
            pred.hasTrait("VMAX"),
            pred.hasTrait("VSTAR"),
            pred.hasTrait("V-UNION"),
          ),
        }),
      ],
    }),
  );
  expect(mon.attacks[0]).toEqual(
    scalingDamageAttack({
      id: "E4117",
      name: "精神强念",
      cost: [5, 11, 11],
      damage: 70,
      damageExpr: expr.mul(20, expr.attachedEnergyUnits("opponent_active")),
    }),
  );
});

test("M4.1 Radiant card rule rejects two copies or two different Radiant Pokémon", () => {
  for (const cards of [
    [{ printId: gardevoir, count: 2 }],
    [
      { printId: gardevoir, count: 1 },
      { printId: "cn:10159", count: 1 },
    ],
  ]) {
    const entries = [...cards, { printId: psychic, count: 58 }];
    const summary = summarizeDeck(entries, (id) => profile.catalog[id], profile.rules, format);
    expect(summary).toMatchObject({
      legal: false,
      radiantViolations: cards.length === 1 ? [gardevoir, gardevoir] : [gardevoir, "cn:10159"],
    });
    expect(validateDeckForFormat(entries, profile.content, profile.rules, format).legal).toBe(
      false,
    );
  }
  expect(
    validateDeckForFormat(
      [
        { printId: gardevoir, count: 1 },
        { printId: psychic, count: 59 },
      ],
      profile.content,
      profile.rules,
      format,
    ).legal,
  ).toBe(true);
});

test("M4.3 all five featured cards enter the same strict practice match without overrides", () => {
  expect(profile.content.unresolvedCombinations).toEqual([]);
  const decks = {
    A: roster({ opening: [pikarom, gardevoir, hollow, "cn:17606", dreepy] }),
    B: roster({ opening: ["cn:14338", "cn:14339", "cn:14340", "cn:9890", "cn:9891"] }),
  };
  const admitted = materialize(profile.content, profile.rules, decks, DEFAULT_RULE_SCRIPTS)!;
  expect(admitted).not.toBeNull();
  expect(admitted.rules.strictCombinationAdmission).toBe(true);
  expect(
    createMatch(
      {
        matchId: "m43-all",
        content: admitted.content,
        rules: admitted.rules,
        decks: admitted.rosters,
        random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
      },
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("candidate");
});
