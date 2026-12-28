import {
  board,
  Energy,
  other,
  queryEffectiveEnergyUnits,
  remainingPrizes,
  type CardScript,
} from "@open-poke-dojo/engine";
import { makeDefenderCounterBonus } from "./combinators.js";
type Query = NonNullable<CardScript["onQueryDamage"]>;
type Context = Parameters<Query>[0];
type Condition = (ctx: Context) => boolean;
const bonus = (key: string, values: number[], matches: Condition): CardScript[] =>
  values.map((value) => ({
    id: "std." + key + "-" + value,
    onQueryDamage(ctx) {
      if (ctx.zone === "attack" && ctx.step === "D1" && matches(ctx)) return { delta: value };
    },
  }));
const hasCondition = (host: Context["user"]) =>
  !!(host.conditions.exclusive || host.conditions.poison || host.conditions.burn);
const hasTool = (host: Context["user"]) => host.attachments.some((a) => a.role === "pokemon_tool");
export const combatCountBonusScripts: readonly CardScript[] = [
  makeDefenderCounterBonus(20),
  {
    id: "std.own-tools-per-30",
    onQueryDamage({ s, seat, zone, step }) {
      if (zone === "attack" && step === "D1")
        return {
          delta:
            30 *
            board(s.players[seat]).reduce(
              (n, h) => n + h.attachments.filter((a) => a.role === "pokemon_tool").length,
              0,
            ),
        };
    },
  },
  ...bonus(
    "prize-behind",
    [80, 90, 100],
    ({ s, seat }) => remainingPrizes(s.players[seat]) > remainingPrizes(s.players[other(seat)]),
  ),
  ...bonus("source-tool", [40, 60, 80], ({ user }) => hasTool(user)),
  ...bonus("defender-tool", [80], ({ defender }) => hasTool(defender)),
  ...bonus("source-special-energy", [90, 100, 140], ({ user }) =>
    user.attachments.some((a) => a.role === "special_energy"),
  ),
  ...bonus("defender-poison", [60, 90, 100, 120], ({ defender }) => !!defender.conditions.poison),
  ...bonus("defender-burn", [40], ({ defender }) => !!defender.conditions.burn),
  ...bonus(
    "defender-confusion",
    [90],
    ({ defender }) => defender.conditions.exclusive?.kind === "confusion",
  ),
  ...bonus("defender-condition", [70, 120], ({ defender }) => hasCondition(defender)),
  ...bonus("source-condition", [160], ({ user }) => hasCondition(user)),
  {
    id: "std.poisoned-attacker-130",
    onQueryDamage: ({ zone, step, user }) =>
      zone === "attack" && step === "D1" && user.conditions.poison ? { delta: 130 } : undefined,
  },
  {
    id: "std.played-supporter-bonus",
    onQueryDamage: ({ zone, step, s }) =>
      zone === "attack" && step === "D1" && s.players[s.current].supporterUsed
        ? { delta: 90 }
        : undefined,
  },
  {
    id: "std.grass-energized-bench",
    onQueryDamage: ({ zone, step, s, seat }) =>
      zone === "attack" && step === "D1"
        ? {
            delta:
              40 *
              s.players[seat].bench.filter((h) =>
                queryEffectiveEnergyUnits(s, h).some((u) => u.includes(Energy.Grass)),
              ).length,
          }
        : undefined,
  },
];
