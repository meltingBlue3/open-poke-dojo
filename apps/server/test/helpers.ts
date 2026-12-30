import { io, type Socket } from "socket.io-client";
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { PRESET_DECKS, standardPlayableContent } from "@open-poke-dojo/test-utils/verification";
import { chooseObserverInput, policyFacts } from "@open-poke-dojo/simulator";
import {
  ClientCommandEnvelopeSchema,
  type BattleViewEnvelope,
  type BattleAck,
  type ClientCommandEnvelope,
  type DeckRecord,
} from "@open-poke-dojo/protocol";
import type { DojoServer } from "../src/app.js";
export async function seedDeck(
  target: Pick<Player, "request"> | ReturnType<typeof api>,
  preset: Pick<DeckRecord, "name" | "format" | "cards"> = PRESET_DECKS[0]!,
): Promise<DeckRecord> {
  const req = typeof target === "function" ? target : target.request;
  return req(
    "decks",
    { name: preset.name, format: preset.format, cards: preset.cards },
    "POST",
    201,
  );
}
export function api(server: DojoServer, token = "") {
  return async (
    path: string,
    body?: object,
    method: "GET" | "POST" | "PATCH" | "DELETE" = body ? "POST" : "GET",
    status = 200,
  ) => {
    const response = await server.app.inject({
      url: "/api/" + path,
      method,
      headers: { authorization: "Bearer " + token },
      ...(body ? { payload: body } : {}),
    });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(status);
    return response.json();
  };
}
export function once<T = unknown>(s: Socket, event: string) {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error("Missing " + event)), 5000);
    s.once(event, (data) => {
      clearTimeout(timeout);
      resolve(data);
    });
  });
}
export async function registerTestUser(server: DojoServer) {
  const email = `trainer-${randomUUID()}@dojo.example`;
  const password = "test-password-123";
  const res = await api(server)("auth/register", { email, password }, "POST", 201);
  return { ...res, email, password } as {
    token: string;
    profile: { trainerId: string; nickname: string; avatar: string; onboarded: boolean };
    email: string;
    password: string;
  };
}
export async function player(server: DojoServer, url: string, token?: string): Promise<Player> {
  const key: string = token ?? (await registerTestUser(server)).token;
  const socket = io(url, { transports: ["websocket"], auth: { token: key }, reconnection: false });
  await once(socket, "connect");
  const request = api(server, key);
  return {
    socket,
    token: key,
    request,
    view: async (id: string): Promise<BattleViewEnvelope> =>
      (await request("matches/" + id + "/view")).envelope,
  };
}
export interface Player {
  socket: Socket;
  token: string;
  request: ReturnType<typeof api>;
  view(id: string): Promise<BattleViewEnvelope>;
}
export async function pair(
  a: Player,
  b: Player,
  selA?: { deckId: string; format: string },
  selB?: { deckId: string; format: string },
) {
  const deckA = selA ?? { deckId: (await seedDeck(a)).id, format: "standard" };
  const deckB = selB ?? { deckId: (await seedDeck(b)).id, format: "standard" };
  const match = once<{ matchId: string }>(a.socket, "queue:matched"),
    other = once(b.socket, "queue:matched");
  const initial = once(a.socket, "battle:view");
  a.socket.emit("queue:join", deckA);
  b.socket.emit("queue:join", deckB);
  const { matchId } = await match;
  await other;
  await initial;
  return matchId;
}
export function command(e: BattleViewEnvelope) {
  const seat = e.observerRole.role === "player" ? e.observerRole.seat : "A";
  return ClientCommandEnvelopeSchema.parse({
    matchId: e.matchId,
    commandId: randomUUID(),
    ...(e.prompt
      ? {
          expectedPromptGeneration: e.prompt.generation,
          payload: chooseObserverInput(
            e.view,
            seat,
            "tactical",
            () => 0.1,
            policyFacts(standardPlayableContent),
          ),
        }
      : { actionToken: e.actionToken, payload: { type: "action", action: { kind: "pass" } } }),
  });
}
export async function acting(a: Player, b: Player, id: string) {
  const v = await a.view(id);
  if (v.prompt || v.actionToken) return { player: a, v };
  return { player: b, v: await b.view(id) };
}
export async function play(a: Player, b: Player, id: string, turn = 1) {
  for (let i = 0; i < 30; i++) {
    const { player, v } = await acting(a, b, id);
    if (v.view.turn >= turn && v.actionToken) return { player, v };
    expect((await submit(player, command(v))).status).toBe("accepted");
  }
  throw Error("Turn not reached");
}
export const submit = (p: Player, c: ClientCommandEnvelope): Promise<BattleAck> =>
  p.socket.timeout(5000).emitWithAck("battle:command", c);
