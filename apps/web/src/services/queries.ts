import { QueryClient, useQuery } from "@tanstack/react-query";
import { type CardCatalogEntry } from "@open-poke-dojo/cards";
import { CARD_CATALOG } from "@open-poke-dojo/cards/verification";
import { useDojoStore } from "./dojoStore";

export const dojoQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: false,
    },
  },
});

const ALL_CATALOG_CARDS: CardCatalogEntry[] = Object.values(CARD_CATALOG).sort((a, b) => {
  const order = { pokemon: 0, trainer: 1, energy: 2 } as const;
  if (order[a.category] !== order[b.category]) return order[a.category] - order[b.category];
  return a.printId - b.printId;
});

export function useCatalogQuery() {
  return useQuery({
    queryKey: ["catalog", "v1"],
    queryFn: async () => ALL_CATALOG_CARDS,
    initialData: ALL_CATALOG_CARDS,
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
  return useQuery({
    queryKey: ["history", history.length, history.map((h) => h.id).join(",")],
    queryFn: async () => history,
    initialData: history,
  });
}
