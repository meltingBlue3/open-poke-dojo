import type { MatchRow } from "@open-poke-dojo/database";
import type {
  BattleViewEnvelope,
  MatchResultSummary,
  PublicCardFaces,
} from "@open-poke-dojo/protocol";

function addPromptFaces(ids: Set<number>, { promptMeta, prompt }: BattleViewEnvelope["view"]) {
  if (promptMeta?.sourcePrint) ids.add(promptMeta.sourcePrint);
  if (promptMeta?.energyPrint) ids.add(promptMeta.energyPrint);
  for (const source of promptMeta?.orderSources ?? []) ids.add(source.print);
  for (const c of prompt?.candidates ?? []) ids.add(c.print);
}

// Only enrich IDs which survived observer projection. Even the keys of the
// opening's print table disclose private cards and must never be sent.
export function visibleFaces(
  frozen: MatchRow["openingSnapshot"]["faces"],
  projected: BattleViewEnvelope["view"] | MatchResultSummary,
) {
  const ids = new Set<number>();
  const add = (values: number[]) => values.forEach((id) => ids.add(id));
  const events =
    "players" in projected ? projected.events : projected.timeline.flatMap((t) => t.events);
  for (const event of events) {
    if ("print" in event && event.print !== undefined) ids.add(event.print);
    if ("prints" in event) add(event.prints);
  }
  if ("players" in projected) {
    if (projected.stadium) ids.add(projected.stadium.print);
    for (const p of Object.values(projected.players)) {
      for (const face of p.faceUpPrizes ?? []) if (face !== null) ids.add(face);
      add(p.discard);
      add(p.lostZone);
      for (const c of p.hand ?? []) ids.add(c.print);
      for (const entity of [p.active, ...p.bench]) {
        if (!entity || !("print" in entity)) continue;
        ids.add(entity.print);
        add(entity.attachments);
        add(entity.forms.flat());
      }
    }
    add(projected.viewing ?? []);
    addPromptFaces(ids, projected);
    for (const m of projected.mulligans) add(m.prints);
    for (const c of projected.staging) ids.add(c.print);
  } else add(projected.keyCardPrintIds);
  const cards: PublicCardFaces = {};
  for (const printId of ids) {
    const face = frozen[printId];
    if (!face) throw Error("Missing frozen card face");
    cards[printId] = face;
  }
  return cards;
}
