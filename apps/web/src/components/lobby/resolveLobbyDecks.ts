import type { UserDeck } from "../../services/dojoStore";
import { checkDeckForPlay, getDeckBreakdown } from "../../utils/deckHelpers";
import type { LobbyDraftModel } from "./useLobbyInputs";

type DeckChoice = LobbyDraftModel["decks"][number];

function primaryFallback(
  { defaultDeck, profileReady, format, matchingFormat, decks }: LobbyDraftModel,
  legalDecks: DeckChoice[],
) {
  return (
    (defaultDeck && profileReady && checkDeckForPlay(defaultDeck, format).legal
      ? defaultDeck.id
      : undefined) ??
    legalDecks[0]?.id ??
    matchingFormat[0]?.id ??
    defaultDeck?.id ??
    decks[0]?.id
  );
}

function opponentFallback(
  { matchingFormat, decks }: LobbyDraftModel,
  legalDecks: DeckChoice[],
  deckAId: string | undefined,
) {
  return (
    legalDecks.find((d) => d.id !== deckAId)?.id ??
    legalDecks[0]?.id ??
    matchingFormat.find((d) => d.id !== deckAId)?.id ??
    matchingFormat[0]?.id ??
    decks.find((d) => d.id !== deckAId)?.id ??
    decks[0]?.id
  );
}

function selectDeckPair(draft: LobbyDraftModel, legalDecks: DeckChoice[]) {
  const { decks, selectedA, selectedB, mode, soloPreviewSlot } = draft;
  const validSelectedA = selectedA && decks.some((d) => d.id === selectedA) ? selectedA : undefined;
  const validSelectedB = selectedB && decks.some((d) => d.id === selectedB) ? selectedB : undefined;
  const roomDeck = mode === "friend_room" ? draft.activeRoom?.ownDeckId : undefined;
  const deckAId = roomDeck ?? validSelectedA ?? primaryFallback(draft, legalDecks);
  const deckBId = validSelectedB ?? opponentFallback(draft, legalDecks, deckAId);
  const deckA = decks.find((d) => d.id === deckAId) ?? null;
  const deckB = decks.find((d) => d.id === deckBId) ?? null;
  const inspectedDeck: UserDeck | null =
    mode === "solo_mirror" && soloPreviewSlot === "B" ? deckB : deckA;
  return { deckAId, deckBId, deckA, deckB, inspectedDeck };
}

export function resolveLobbyDecks(draft: LobbyDraftModel) {
  const { mode, format, matchingFormat, profileReady, soloPreviewSlot, isOnlineAuthed } = draft;
  const legalDecks = matchingFormat.filter(
    (d) => profileReady && checkDeckForPlay(d, format).legal,
  );
  const isSingleLegalDeck = legalDecks.length === 1;

  const pair = selectDeckPair(draft, legalDecks);
  const { deckA, deckB, inspectedDeck } = pair;
  const legalityA = deckA ? checkDeckForPlay(deckA, format) : null;
  const legalityB = deckB ? checkDeckForPlay(deckB, format) : null;
  const inspectedLegality =
    mode === "solo_mirror" && soloPreviewSlot === "B" ? legalityB : legalityA;
  const inspectedBreakdown = inspectedDeck
    ? getDeckBreakdown(inspectedDeck.cards, inspectedDeck.format)
    : null;

  const canLaunch = Boolean(
    isOnlineAuthed &&
    profileReady &&
    deckA &&
    legalityA?.legal &&
    (mode === "solo_mirror" || mode === "ai_practice" ? Boolean(deckB && legalityB?.legal) : true),
  );
  const isSingleDeckMirror = Boolean(
    isSingleLegalDeck &&
    deckA &&
    deckB &&
    deckA.id === deckB.id &&
    (mode === "solo_mirror" || mode === "ai_practice"),
  );
  return {
    ...draft,
    ...pair,
    legalDecks,
    isSingleLegalDeck,
    legalityA,
    legalityB,
    inspectedLegality,
    inspectedBreakdown,
    canLaunch,
    isSingleDeckMirror,
  };
}
