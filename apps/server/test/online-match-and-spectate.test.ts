import { verificationProvider } from "../src/content.js";
import { it, expect, vi } from "vitest";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { createDojoServer } from "../src/app.js";
import { acting, player, pair, play, once, seedDeck, submit, command } from "./helpers.js";
it("pairs online, plays setup and turns, publishes results and public replay", async () => {
  const server = await createDojoServer({ provider: await verificationProvider() });
  try {
    const url = await server.listen(0),
      a = await player(server, url),
      b = await player(server, url);
    const matchId = await pair(a, b);
    expect((await a.request("matches/active")).matches[0].matchId).toBe(matchId);
    const { player: actor, v } = await play(a, b, matchId, 3);
    const receipt = command(v);
    const endpoint = "matches/" + matchId + "/commands";
    expect(await actor.request(endpoint, receipt)).not.toHaveProperty("finalView");
    const end = once(b.socket, "battle:result");
    a.socket.emit("battle:concede", { matchId });
    const result = await end;
    const retry = await actor.request(endpoint, receipt);
    expect(retry).toMatchObject({
      status: "idempotent_replay",
      finalView: {
        result,
        envelope: {
          observerRole: v.observerRole,
          prompt: null,
          legalActions: [],
        },
      },
    });
    const rival = v.observerRole.role === "player" && v.observerRole.seat === "A" ? "B" : "A";
    expect(retry.finalView.envelope.view.players[rival].hand).toBeNull();
    expect(JSON.stringify(retry.finalView)).not.toMatch(
      /openingSnapshot|actionToken|commitVersion/,
    );
    await actor.request(endpoint + "?as=" + rival, receipt, "POST", 403);
    expect((await a.request("matches/history")).history[0]).toMatchObject({
      matchId,
      result,
      reason: "concede",
    });
    const replay = await b.request("matches/" + matchId + "/replay");
    expect(replay.result).toEqual(result);
    expect(JSON.stringify(replay)).not.toMatch(
      /"(hand|inputs|commands|seed|stateSnapshot|searchRef|commitVersion|actionToken|elo|rank|mmr|tier|ladder)":/,
    );
  } finally {
    await server.close();
  }
});
it("returns the acting online seat's deck-out view in the committing HTTP response", async () => {
  const server = await createDojoServer({ provider: await verificationProvider() });
  try {
    const url = await server.listen(0),
      a = await player(server, url),
      b = await player(server, url);
    const id = await pair(a, b);
    await play(a, b, id);
    const read = vi.spyOn(server.coordinator.repo, "getMatchReplay");
    for (let i = 0; i < 120; i++) {
      const { player: actor, v } = await acting(a, b, id);
      const { status, finalView } = await actor.request("matches/" + id + "/commands", command(v));
      expect(status).toBe("accepted");
      if (!finalView) continue;
      expect(read).not.toHaveBeenCalled();
      const seat = v.observerRole.role === "player" ? v.observerRole.seat : null;
      expect(finalView).toMatchObject({
        matchMeta: { matchId: id, status: "ended", seat },
        envelope: {
          observerRole: v.observerRole,
          legalActions: [],
          prompt: null,
          view: { result: { reason: "deck_out", winner: seat } },
        },
        result: { matchId: id, reason: "deck_out", winner: seat },
      });
      expect(finalView.envelope.view.players[seat === "A" ? "B" : "A"].hand).toBeNull();
      expect(JSON.stringify(finalView)).not.toMatch(
        /openingSnapshot|actionToken|commitVersion|searchRef/,
      );
      return;
    }
    throw Error("No deck-out response");
  } finally {
    await server.close();
  }
}, 60000);
it("enforces friend room spectator permission on sockets and HTTP", async () => {
  const server = await createDojoServer({ provider: await verificationProvider() });
  try {
    const url = await server.listen(0),
      a = await player(server, url),
      b = await player(server, url),
      c = await player(server, url);
    const deckA = await seedDeck(a),
      deckB = await seedDeck(b);
    for (const spectators of [true, false]) {
      const room = once<{ roomCode: string }>(a.socket, "room:update");
      a.socket.emit("room:create", { deckId: deckA.id, format: deckA.format, spectators });
      const { roomCode } = await room;
      expect(roomCode).toMatch(/^\d{3}-\d{3}$/);
      const joined = once(a.socket, "room:update");
      b.socket.emit("room:join", { roomCode, deckId: deckB.id });
      await joined;
      const ready = once(a.socket, "room:update");
      a.socket.emit("room:ready", { roomCode, ready: true });
      await ready;
      const started = once<{ matchId: string }>(a.socket, "room:update");
      b.socket.emit("room:ready", { roomCode, ready: true });
      const { matchId } = await started;
      expect((await c.request("rooms/" + roomCode)).matchId).toBe(matchId);
      const response = once<BattleViewEnvelope>(
        c.socket,
        spectators ? "battle:view" : "battle:error",
      );
      c.socket.emit("spectate:join", { roomCode });
      if (spectators) {
        const v = await response;
        expect(v).toMatchObject({
          observerRole: { role: "spectator" },
          legalActions: [],
          prompt: null,
          view: {
            players: { A: { hand: null }, B: { hand: null } },
            viewing: null,
            provisionalCoins: null,
            prompt: null,
          },
        });
        expect(v.actionToken).toBeUndefined();
        const next = once<BattleViewEnvelope>(c.socket, "battle:view");
        await play(a, b, matchId);
        expect((await next).observerRole.role).toBe("spectator");
        await c.request("matches/" + matchId + "/concede", {}, "POST", 403);
      } else {
        expect(await response).toMatchObject({ code: "rejected" });
        await c.request("matches/" + matchId + "/view", undefined, "GET", 403);
      }
      const path = "matches/" + matchId;
      const { result } = await a.request(path + "/concede", {});
      if (spectators) {
        const recovered = await c.request(path + "/view");
        expect(recovered).toMatchObject({
          result,
          envelope: {
            observerRole: { role: "spectator" },
            prompt: null,
            legalActions: [],
            view: { players: { A: { hand: null }, B: { hand: null } } },
          },
        });
        expect(JSON.stringify(recovered)).not.toMatch(
          /actionToken|searchRef|openingSnapshot|commitVersion/,
        );
      } else await c.request(path + "/view", undefined, "GET", 403);
    }
  } finally {
    await server.close();
  }
});
it("hosts seat B and commits its decisions and actions", async () => {
  const server = await createDojoServer({ provider: await verificationProvider() });
  try {
    const a = await player(server, await server.listen(0));
    const selection = { deckId: (await seedDeck(a)).id, format: "standard" };
    await a.request("matches/ai", { ...selection, seed: 42 }, "POST", 400);
    const mismatch = await server.app.inject({
      method: "POST",
      url: "/api/matches/ai",
      headers: { authorization: "Bearer " + a.token, "idempotency-key": "different" },
      payload: { ...selection, requestId: "retry" },
    });
    expect(mismatch.statusCode).toBe(400);
    expect((await a.request("matches/active")).matches).toEqual([]);
    const { matchId } = await a.request(
      "matches/ai",
      { ...selection, requestId: "retry" },
      "POST",
      201,
    );
    expect(
      (await a.request("matches/ai", { ...selection, requestId: "retry" }, "POST", 201)).matchId,
    ).toBe(matchId);
    for (let i = 0; i < 200; i++) {
      const v = await a.view(matchId);
      if (v.view.turn >= 3 || v.view.result) break;
      if (v.prompt || v.actionToken) expect((await submit(a, command(v))).status).toBe("accepted");
      else await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const final = await a.view(matchId);
    expect(final.view.turn >= 3 || !!final.view.result).toBe(true);
    const { commands } = await server.coordinator.repo.getMatchReplay(matchId);
    expect(commands.some((c) => c.seat === "B" && c.inputPayload.payload.type === "action")).toBe(
      true,
    );
  } finally {
    await server.close();
  }
});
