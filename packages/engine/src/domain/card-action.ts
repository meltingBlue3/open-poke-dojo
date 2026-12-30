import { isCardPrintId } from "./identity.js";
import type { SeatId } from "./content.js";

/** Only public positions cross the wire. Costs, private options and opponents' cards use prompts. */
export interface CardAction {
  kind: "card_action";
  scriptId: string;
  sourceRef: string;
  targets?: number[];
}
export type ActionSourceZone = "board" | "discard" | "attachment" | "stadium";
export interface ActionSource {
  zone: ActionSourceZone;
  seat: SeatId;
  version: number;
  index: number;
  attachment?: number;
}
export function actionSourceRef({ zone, seat, version, index, attachment }: ActionSource) {
  const prefix = [zone, seat, version, index];
  if (attachment !== undefined) prefix.push(attachment);
  return prefix.join("-");
}

export function actionSource(ref: string): ActionSource | undefined {
  const match =
    /^(board|discard|attachment|stadium)-([AB])-(0|[1-9]\d*)-(0|[1-9]\d*)(?:-(0|[1-9]\d*))?$/.exec(
      ref,
    );
  if (!match) return;
  const [, tag, side, v, i, n] = match;
  const zone = tag as ActionSourceZone,
    seat = side as SeatId;
  const version = Number(v),
    index = Number(i);
  if (!Number.isSafeInteger(version) || index >= 60 || (tag === "attachment") !== (n !== undefined))
    return;
  if (n !== undefined && Number(n) >= 60) return;
  return { zone, seat, version, index, ...(n === undefined ? {} : { attachment: Number(n) }) };
}

/** The public source Print is part of the move's display identity, never an instance ID. */
export function borrowedAttackRef(scriptId: string, print: string, slot: string) {
  if (!scriptId || scriptId.includes(":") || !isCardPrintId(print) || !slot)
    throw Error("invalid borrowed attack reference");
  return scriptId + ":" + print + ":" + slot;
}
export function borrowedAttackSource(ref: string) {
  const match = /^([^:]+):((?:cn|en|ja):[^:]+):(.+)$/.exec(ref);
  if (!match || !isCardPrintId(match[2])) return;
  return { scriptId: match[1]!, print: match[2], slot: match[3]! };
}
