import { verificationProvider } from "../src/content.js";
import { PRESET_DECKS } from "@open-poke-dojo/cards/verification";
import { AvatarAttributeSchema } from "@open-poke-dojo/protocol";
import { it, expect } from "vitest";
import { createDojoServer } from "../src/app.js";
import { api, player, once, seedDeck } from "./helpers.js";
it("authenticates trainers without preset decks, persists profile, decks and friendships and publishes presence", async () => {
  const server = await createDojoServer({ provider: await verificationProvider() });
  try {
    const url = await server.listen(0),
      publicApi = api(server);
    expect(await publicApi("health")).toEqual({ ok: true, driver: "pglite" });
    expect((await publicApi("catalog")).presets).toEqual([]);
    await publicApi("auth/me", undefined, "GET", 401);
    const credentials = { email: "test@dojo.example", password: "sample-password" };
    const user = await publicApi("auth/register", credentials, "POST", 201);
    await publicApi("auth/register", credentials, "POST", 409);
    await publicApi("auth/login", { ...credentials, password: "wrong" }, "POST", 401);
    const login = await publicApi("auth/login", credentials);
    expect(login.profile).toEqual(user.profile);
    expect(login.profile.onboarded).toBe(false);
    expect(login.profile.defaultDeckId).toBeNull();
    expect(AvatarAttributeSchema.options).toContain(login.profile.avatar);
    const request = api(server, login.token),
      guest = await player(server, url);
    const guestProfile = (await guest.request("auth/me")).profile;
    const toTrainerId = guestProfile.trainerId;
    expect(guestProfile.onboarded).toBe(false);
    expect(guestProfile.defaultDeckId).toBeNull();
    expect(AvatarAttributeSchema.options).toContain(guestProfile.avatar);
    expect(
      (await request("friends/search?trainerId=" + encodeURIComponent(toTrainerId))).online,
    ).toBe(true);
    expect(await request("decks")).toEqual([]);
    expect(await guest.request("decks")).toEqual([]);
    expect(JSON.stringify(user)).not.toMatch(/"(rank|elo|mmr|tier|ladder)":/i);
    await request("onboarding/step2", {}, "POST", 404);
    await request("decks/presets", {}, "POST", 404);
    const first = { nickname: "Tester", avatar: "fire" };
    const updatedProfile = await request("onboarding/step1", first);
    expect(updatedProfile).toMatchObject({ ...first, onboarded: true, defaultDeckId: null });
    expect(await request("profile", { nickname: "Tester 2" }, "PATCH")).toMatchObject({
      nickname: "Tester 2",
      avatar: "fire",
      onboarded: true,
    });
    const { cards, format } = PRESET_DECKS[0]!;
    expect((await request("decks/validate", { cards, format })).legal).toBe(true);
    expect(await request("decks/import", { code: "2 x 3", format })).toEqual({
      format,
      cards: [{ printId: 2, count: 3 }],
    });
    expect((await request("decks/import", { code: JSON.stringify(cards), format })).cards).toEqual(
      cards,
    );
    const deck = await seedDeck(request, PRESET_DECKS[0]!);
    const secondDeck = await seedDeck(request, PRESET_DECKS[1]!);
    const patch = {
      defaultDeckId: deck.id,
      settings: { ...updatedProfile.settings, volume: 0.4 },
      cosmetics: { ...updatedProfile.cosmetics, coinId: "silver" },
    };
    expect(await request("profile", patch, "PATCH")).toMatchObject(patch);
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
    expect((await request("auth/me")).profile.defaultDeckId).toBe(secondDeck.id);
    expect(await request("decks/" + secondDeck.id, undefined, "DELETE")).toEqual({ deleted: true });
    expect(await request("decks")).toEqual([]);
    expect((await request("auth/me")).profile.defaultDeckId).toBeNull();
    guest.socket.close();
  } finally {
    await server.close();
  }
});
