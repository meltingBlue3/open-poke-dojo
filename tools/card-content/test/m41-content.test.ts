import { expect, test } from "vitest";
import { buildPackage } from "@open-poke-dojo/cards";
import { findBehaviorResolutionErrors, createMatch } from "@open-poke-dojo/engine";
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
    expect(packageM41.profiles.standard!.content.prints[id]).toBeUndefined();
  }
  expect(findBehaviorResolutionErrors(profile.content)).toEqual([]);
  expect(auditContentBundle(profile.content, profile.catalog, [], profile.rules)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
});

test("M4.1 Stadium and Radiant definitions exactly match the validated M2.3 builders", () => {
  const d = profile.content.definitions.Y1547!;
  expect(d).toEqual(
    staticStadiumCard({
      gameplayId: "Y1547",
      definitionId: "T0645",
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
  const mon = profile.content.definitions.Y1008!;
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
      { printId: 10159, count: 1 },
    ],
  ]) {
    const entries = [...cards, { printId: psychic, count: 58 }];
    const summary = summarizeDeck(entries, (id) => profile.catalog[id], profile.rules, format);
    expect(summary).toMatchObject({
      legal: false,
      radiantViolations: cards.length === 1 ? [gardevoir, gardevoir] : [gardevoir, 10159],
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

test("M4.1 unresolved GX is rejected at pair admission before play", () => {
  const decks = { A: roster({ opening: [pikarom] }), B: roster({ opening: [dreepy] }) };
  expect(materialize(profile.content, profile.rules, decks)).toBeNull();
  expect(
    createMatch({
      matchId: "blocked-m41",
      content: profile.content,
      rules: profile.rules,
      decks,
      random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
    }),
  ).toMatchObject({ status: "unresolved_ruling", diagnostic: { sources: ["Y323.v1"] } });
});

test("M4.1 isolates Hollow plus the available Tera definition until dual-overflow owner order is fixed", () => {
  const decks = {
    A: roster({ opening: [dreepy, hollow] }),
    B: roster({ opening: [dreepy, 17606] }),
  };
  expect(materialize(profile.content, profile.rules, decks)).toBeNull();
  expect(
    createMatch({
      matchId: "blocked-tera-order",
      content: profile.content,
      rules: profile.rules,
      decks,
      random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
    }),
  ).toMatchObject({ status: "unresolved_ruling", diagnostic: { sources: ["T0645", "Y1459.v1"] } });
});
