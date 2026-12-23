import { QueryClient, useQuery } from "@tanstack/react-query";
import type { Format } from "@open-poke-dojo/cards/client";
import { catalogScope, cardsForFormat } from "./catalog";
import { useDojoStore } from "./dojoStore";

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

export function useCatalogQuery(format: Format) {
  return useQuery({
    queryKey: ["catalog", catalogScope(), format],
    queryFn: async () => sortedCards(format),
    initialData: () => sortedCards(format),
  });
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
