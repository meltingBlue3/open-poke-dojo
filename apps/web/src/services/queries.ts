import { comparePrintId } from "@open-poke-dojo/cards/print-id";
import { QueryClient, useQuery, useQueries } from "@tanstack/react-query";
import type { Format } from "@open-poke-dojo/cards/client";
import {
  catalog,
  catalogScope,
  CatalogChanged,
  selectedPrintFaces,
  ensurePrintFaces,
  arePrintFacesLoaded,
} from "./catalog";
import { useDojoStore, computeDeckAccent } from "./dojoStore";

export const dojoQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: false,
    },
  },
});

function printQuery(format: Format, printIds: readonly string[], enabled = true) {
  const ids = [...new Set(printIds)].sort(comparePrintId);
  return {
    queryKey: [
      "printed-faces",
      catalogScope(),
      format,
      catalog.formatRevisions?.[format] ?? null,
      catalog.browseRevision ?? null,
      ids,
    ] as const,
    queryFn: async () => {
      const faces = await ensurePrintFaces(format, ids);
      const state = useDojoStore.getState();
      const decks = state.decks.map((deck) => {
        if (
          deck.format !== format ||
          !arePrintFacesLoaded(
            format,
            deck.cards.map((c) => c.printId),
          )
        )
          return deck;
        const accentHex = computeDeckAccent(deck.cards, format);
        return accentHex === deck.accentHex ? deck : { ...deck, accentHex };
      });
      if (decks.some((d, i) => d !== state.decks[i]))
        useDojoStore.setState({ decks, deckRevision: state.deckRevision + 1 });
      return faces;
    },
    initialData: () =>
      arePrintFacesLoaded(format, ids) ? selectedPrintFaces(format, ids) : undefined,
    enabled: enabled && catalog.formats.includes(format),
    staleTime: Infinity,
  };
}
export function usePrintFaces(format: Format, ids: readonly string[], enabled = true) {
  return useQuery(printQuery(format, ids, enabled));
}
interface DeckScope {
  format: Format;
  cards: readonly { printId: string }[];
}
export function useDeckProfiles(decks: readonly DeckScope[]) {
  const groups = new Map<Format, Set<string>>();
  for (const deck of decks) {
    if (!catalog.formats.includes(deck.format)) continue;
    const ids = groups.get(deck.format) ?? new Set<string>();
    for (const card of deck.cards) ids.add(card.printId);
    groups.set(deck.format, ids);
  }
  const results = useQueries({
    queries: [...groups].map(([format, ids]) => printQuery(format, [...ids])),
  });
  return {
    pending: results.some((q) => q.isPending && !q.isError),
    failed: results.some((q) => q.isError),
    error:
      results.find((q) => q.error instanceof CatalogChanged)?.error ??
      results.find((q) => q.isError)?.error,
    retry: () => results.filter((q) => q.isError).forEach((q) => void q.refetch()),
  };
}
export function useDecksQuery() {
  const decks = useDojoStore((s) => s.decks);
  const deckRevision = useDojoStore((s) => s.deckRevision);
  return useQuery({
    queryKey: ["decks", deckRevision],
    queryFn: async () => decks,
    initialData: decks,
  });
}

export function useFriendsQuery() {
  const friends = useDojoStore((s) => s.friends);
  return useQuery({
    queryKey: [
      "friends",
      friends.length,
      friends.map((f) => `${f.trainerId}:${f.status}`).join(","),
    ],
    queryFn: async () => friends,
    initialData: friends,
  });
}

export function useMatchHistoryQuery() {
  const history = useDojoStore((s) => s.history);
  // Already loaded from the server by the store; preserve updated frozen faces even
  // when a newly finished match and the subsequent history fetch have the same ID.
  return { data: history };
}
