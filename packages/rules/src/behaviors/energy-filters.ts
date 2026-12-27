import {
  board,
  pokemon,
  definition,
  type CardInstanceId,
  type ScriptState,
  type SeatId,
  type InPlayEntityRecord,
  canAttachEnergy,
} from "@open-poke-dojo/engine";

export function basicType(s: ScriptState, card: CardInstanceId) {
  const d = definition(s, card);
  return d.category === "energy" && d.basic ? d.provides?.[0] : undefined;
}

export function ancient(s: ScriptState, host: InPlayEntityRecord) {
  return pokemon(s, host).ruleTags?.includes("ancient") === true;
}

export function eligibleAncients(
  s: ScriptState,
  seat: SeatId,
  exclude?: InPlayEntityRecord["id"],
  spent?: CardInstanceId,
) {
  const cards = s.players[seat].discard.filter((c) => c !== spent && basicType(s, c) !== undefined);
  return board(s.players[seat]).filter(
    (h) =>
      h.id !== exclude &&
      ancient(s, h) &&
      cards.some((c) => canAttachEnergy(s, h, definition(s, c), "discard")),
  );
}

export const hasEnergy = (h: InPlayEntityRecord) =>
  h.attachments.some((a) => a.role.endsWith("energy"));
