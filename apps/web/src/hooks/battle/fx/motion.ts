import type { DamageFloatBadge } from "../../../components/battle/BattleFieldCard";
import type { Anchor, Owner, Slot } from "./transition";

export interface Pulse {
  kind:
    | "charge"
    | "cast"
    | "block"
    | "status"
    | "ability"
    | "enter"
    | "evolve"
    | "shuffle"
    | "energy"
    | "tool"
    | "discard"
    | "lost"
    | "stadium";
  at: Anchor;
  text?: string;
  delay?: number;
}

export interface Flight {
  kind:
    | "draw"
    | "prize"
    | "reveal"
    | "energy"
    | "tool"
    | "counter"
    | "knockout"
    | "discard"
    | "lost"
    | "return"
    | "swap"
    | "trainer"
    | "stadium"
    | "opening";
  owner: Owner;
  from: Anchor;
  to: Anchor;
  print?: string | undefined;
  code?: number | undefined;
  delay?: number;
  impact?: DamageFloatBadge;
  previous?: boolean;
  previousTarget?: boolean;
}

export interface Motion {
  pulses: Pulse[];
  flights: Flight[];
  moves: { from: Slot; to: Slot }[];
  floats: Record<string, DamageFloatBadge>;
  departingFloats: Partial<Record<Slot, DamageFloatBadge>>;
}
