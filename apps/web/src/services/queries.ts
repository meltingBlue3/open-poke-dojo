import { QueryClient, useQuery, useQueries } from "@tanstack/react-query";
import type { Format } from "@open-poke-dojo/cards/client";
import {
  catalog,
  catalogScope,
  CatalogChanged,
  cardsForFormat,
  ensureFormatCatalog,
  isFormatCatalogLoaded,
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

function sortedCards(format: Format) {
  return Object.values(cardsForFormat(format)).sort((a, b) => {
    const order = { pokemon: 0, trainer: 1, energy: 2 } as const;
    if (order[a.category] !== order[b.category]) return order[a.category] - order[b.category];
    return a.printId - b.printId;
  });
}

function catalogQuery(format: Format, enabled = true) {
  return {
    queryKey: [
      "catalog",
      catalogScope(),
      format,
      catalog.formatRevisions?.[format] ?? null,
    ] as const,
    queryFn: async () => {
      await ensureFormatCatalog(format);
      // Deck records can arrive before their profile; refresh cosmetic accents only.
      const state = useDojoStore.getState();
      const decks = state.decks.map((deck) => {
        if (deck.format !== format) return deck;
        const accentHex = computeDeckAccent(deck.cards, format);
        return accentHex === deck.accentHex ? deck : { ...deck, accentHex };
      });
      if (decks.some((deck, i) => deck !== state.decks[i]))
        useDojoStore.setState({ decks, deckRevision: state.deckRevision + 1 });
      return sortedCards(format);
    },
    initialData: () => (isFormatCatalogLoaded(format) ? sortedCards(format) : undefined),
    enabled: enabled && catalog.formats.includes(format),
    staleTime: Infinity,
  };
}

export function useCatalogQuery(format: Format, enabled = true) {
  return useQuery(catalogQuery(format, enabled));
}

/** Mount only the profiles that the next screen actually needs. */
export function useCatalogProfiles(formats: readonly Format[]) {
  const selected = [...new Set(formats)].filter((format) => catalog.formats.includes(format));
  const results = useQueries({ queries: selected.map((format) => catalogQuery(format)) });
  return {
    pending: results.some((query) => query.isPending && !query.isError),
    failed: results.some((query) => query.isError),
    error: results.find((query) => query.error instanceof CatalogChanged)?.error,
    retry: () => results.filter((query) => query.isError).forEach((query) => void query.refetch()),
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
