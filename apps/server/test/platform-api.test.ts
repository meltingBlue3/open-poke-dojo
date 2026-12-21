import { verificationProvider } from "../src/content.js";
import { it, expect } from "vitest";
import { createDojoServer } from "../src/app.js";
import { api, player, once, selection } from "./helpers.js";
it("authenticates trainers, persists onboarding, decks and friendships and publishes presence", async () => {
  const server = await createDojoServer({ provider: await verificationProvider() });
  try {
    const url = await server.listen(0),
      publicApi = api(server);
    expect(await publicApi("health")).toEqual({ ok: true, driver: "pglite" });
    await publicApi("auth/me", undefined, "GET", 401);
    const credentials = { email: "test@dojo.example", password: "sample-password" };
    const user = await publicApi("auth/register", credentials, "POST", 201);
    await publicApi("auth/register", credentials, "POST", 409);
    await publicApi("auth/login", { ...credentials, password: "wrong" }, "POST", 401);
    const login = await publicApi("auth/login", credentials);
    expect(login.profile.onboarded).toBe(false);
    expect(login.profile).toEqual(user.profile);
    const request = api(server, login.token),
      guest = await player(server, url);
    const toTrainerId = (await guest.request("auth/me")).profile.trainerId;
    expect(
      (await request("friends/search?trainerId=" + encodeURIComponent(toTrainerId))).online,
    ).toBe(true);
    const decks = await request("decks");
    expect(decks).toHaveLength(4);
    expect(await guest.request("decks")).toHaveLength(4);
    expect(JSON.stringify([decks, user])).not.toMatch(/"(rank|elo|mmr|tier|ladder)":/i);
    const first = { nickname: "Tester", avatar: "fire" };
    expect(await request("onboarding/step1", first)).toMatchObject(first);
    const profile = await request("onboarding/step2", { deckId: selection.deckId });
    expect(profile.onboarded).toBe(true);
    expect(decks.map((d: { id: string }) => d.id)).toContain(profile.defaultDeckId);
    const patch = {
      settings: { ...profile.settings, volume: 0.4 },
      cosmetics: { ...profile.cosmetics, coinId: "silver" },
    };
    expect(await request("profile", patch, "PATCH")).toMatchObject(patch);
    const { cards, format } = decks[0];
    expect((await request("decks/validate", { cards, format })).legal).toBe(true);
    expect(await request("decks/import", { code: "2 x 3", format })).toEqual({
      format,
      cards: [{ printId: 2, count: 3 }],
    });
    expect((await request("decks/import", { code: JSON.stringify(cards), format })).cards).toEqual(
      cards,
    );
    const deck = await request("decks", { name: "New", cards, format }, "POST", 201);
    expect(
      await request(
        "decks/" + deck.id,
        { name: "Updated", expectedRevision: deck.revision },
        "PATCH",
      ),
    ).toMatchObject({ name: "Updated", revision: 2 });
    await request("decks/" + deck.id, { name: "Stale", expectedRevision: 1 }, "PATCH", 409);
    await request("decks/" + deck.id, { name: "Blind write" }, "PATCH", 400);
    expect((await guest.request("decks/" + deck.id, undefined, "DELETE")).deleted).toBe(false);
    for (const accept of [false, true]) {
      const alert = once(guest.socket, "friend:request");
      const req = await request("friends/request", { toTrainerId }, "POST", 201);
      expect(await alert).toEqual(req);
      const response = await guest.request("friends/requests/" + req.id + "/respond", { accept });
      expect(response.request.status).toBe(accept ? "accepted" : "declined");
    }
    expect((await request("friends")).friends).toMatchObject([
      { trainerId: toTrainerId, online: true },
    ]);
    const shared = once(guest.socket, "deck:share");
    const share = await request("friends/share-deck", { toTrainerId, deckId: deck.id });
    expect(await shared).toEqual(share);
    expect((await request("decks/import", { code: share.code, format })).cards).toEqual(cards);
    expect(await request("decks/" + deck.id, undefined, "DELETE")).toEqual({ deleted: true });
    await request("decks/" + profile.defaultDeckId, undefined, "DELETE");
    expect((await request("auth/me")).profile.defaultDeckId).toBe((await request("decks"))[0].id);
    guest.socket.close();
  } finally {
    await server.close();
  }
});
