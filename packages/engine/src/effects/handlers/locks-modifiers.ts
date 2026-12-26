import { combatOps, flowOps } from "../operations.js";
import { owner, completeHandler } from "./shared.js";

export const locksModifiersHandlers = Object.freeze([
  completeHandler("modifier", ({ tx }, n) => flowOps.modify(tx, n)),
  completeHandler("condition", ({ tx, seat }, n) =>
    combatOps.condition(tx, owner(seat, n.side), n.spec),
  ),
] as const);
