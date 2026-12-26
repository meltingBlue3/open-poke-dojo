import { z } from "zod";
import { count, energy, tag } from "./schema-primitives.js";

type Data = Record<string, unknown>;
function group(move: Data, name: string, keys: Record<string, string>) {
  const entries = Object.entries(keys).filter(([key]) => key in move);
  if (!entries.length) return;
  if (name in move) throw Error("ambiguous legacy attack fields");
  move[name] = Object.fromEntries(entries.map(([key, k]) => [k, move[key]]));
  for (const [key] of entries) delete move[key];
}

function migratePrizeBonus(move: Data) {
  const keys = [
    "extraPrizeOnKnockout",
    "extraPrizeOnBasicKnockout",
    "extraPrizeOnTraitKnockout",
  ].filter((key) => key in move);
  if (!keys.length) return;
  if (keys.length !== 1 || move.prizeBonus) throw Error("ambiguous legacy prize bonus");
  const key = keys[0]!,
    amount = move[key];
  if (key === "extraPrizeOnTraitKnockout") {
    const spec = z.strictObject({ count, traits: tag.array().min(1) }).parse(amount);
    move.prizeBonus = {
      count: spec.count,
      where: { kind: "any", predicates: spec.traits.map((value) => ({ kind: "hasTrait", value })) },
    };
  } else
    move.prizeBonus = {
      count: amount,
      ...(key === "extraPrizeOnBasicKnockout" ? { where: { kind: "basic", value: true } } : {}),
    };
  delete move[key];
}

function migrateResource(move: Data) {
  if (!("prizeOrEnergyDamage" in move || "discardTopDamage" in move)) return;
  if (
    move.preDamageEffect ||
    move.preDamageCount ||
    (move.discardTopDamage && move.prizeOrEnergyDamage)
  )
    throw Error("ambiguous legacy attack resource");
  if ("prizeOrEnergyDamage" in move) {
    const { kind, attribute, per } = z
      .strictObject({
        kind: z.enum(["reveal_prize", "discard_hand_energy", "lost_board_energy"]),
        attribute: energy,
        per: count,
      })
      .parse(move.prizeOrEnergyDamage);
    move.preDamageEffect = [{ kind: "behavior", id: "resource." + kind, params: { attribute } }];
    move.preDamageCount = {
      step: 0,
      per,
      ...(kind === "lost_board_energy" ? { removeAfter: "lost_zone" } : {}),
    };
    delete move.prizeOrEnergyDamage;
  } else {
    const spec = z
      .strictObject({ count: count.max(60), perEnergy: count })
      .parse(move.discardTopDamage);
    move.preDamageEffect = [
      { kind: "behavior", id: "resource.discard_top", params: { count: spec.count } },
    ];
    move.preDamageCount = { step: 0, per: spec.perEnergy };
    delete move.discardTopDamage;
  }
}

function migrateCoin(move: Data) {
  if (
    ["coinDamage", "coinDamageUntilTails", "failOnTails", "coin"].filter((k) => k in move).length >
    1
  )
    throw Error("ambiguous legacy attack coins");
  if ("coinDamageUntilTails" in move) {
    move.coin = {
      count: "until_tails",
      ...z.strictObject({ per: count }).parse(move.coinDamageUntilTails),
    };
    delete move.coinDamageUntilTails;
  }
  if ("coinDamage" in move) {
    move.coin = move.coinDamage;
    delete move.coinDamage;
  }
  if ("failOnTails" in move) {
    if (z.boolean().parse(move.failOnTails)) move.coin = "fail_on_tails";
    delete move.failOnTails;
  }
}

export function normalizeAttackFields(move: Data) {
  migratePrizeBonus(move);
  migrateResource(move);
  migrateCoin(move);
  group(move, "targets", {
    benchDamage: "benchDamage",
    targetCount: "count",
    benchDamageAll: "all",
    benchDamageTraits: "traits",
    damageTarget: "zone",
    extraEnergyBenchDamage: "extraEnergy",
  });
  group(move, "recoil", { selfDamage: "user", selfBenchDamage: "bench" });
  group(move, "ignore", {
    ignoreWeakness: "weakness",
    ignoreResistance: "resistance",
    ignoreDefenderEffects: "defenderEffects",
  });
  group(move, "requirements", {
    requiresBench: "bench",
    requiresSupporter: "supporter",
    firstTurn: "firstTurn",
    minLostZone: "minLostZone",
  });
  if ("altCostIfOpponentTrait" in move) {
    if (move.alternateCost) throw Error("ambiguous legacy attack cost");
    const spec = z
      .strictObject({ trait: tag, cost: energy.array() })
      .parse(move.altCostIfOpponentTrait);
    move.alternateCost = { when: "opponent_trait", ...spec };
    delete move.altCostIfOpponentTrait;
  }
  if ("copyOwnBenchAttack" in move) {
    if (move.copy || move.copyOpponentAttack) throw Error("ambiguous legacy copy");
    move.copy = { from: "bench", trait: move.copyOwnBenchAttack };
    delete move.copyOwnBenchAttack;
  }
  if ("copyOpponentAttack" in move) {
    if (z.boolean().parse(move.copyOpponentAttack)) move.copy = { from: "opponent" };
    delete move.copyOpponentAttack;
  }
  return move;
}
