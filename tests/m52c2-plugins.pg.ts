import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { buildPackage } from "../packages/cards/src/index.js";
import { createDojoServer, type DojoServer } from "../apps/server/src/app.js";
import { packageProvider } from "../apps/server/src/content.js";
import { api, seedDeck } from "../apps/server/test/helpers.js";
import { play } from "../apps/server/test/mirror.js";
import { sample } from "../apps/server/test/sample.js";
import { temporaryPostgres } from "../packages/database/test/cluster.js";
import { sha256 } from "../tools/card-content/src/hash.js";
import { derived, format } from "../tools/card-content/test/m52a-fixture.js";

test("a different host resumes the shipped private bottom-Trainer choice from PostgreSQL", async () => {
  const pg = await temporaryPostgres();
  const hosts: DojoServer[] = [];
  try {
    const db = await pg.connect("cs1-5c-writer");
    await db.ensureSchema();
    const provider = packageProvider(buildPackage(derived.body, sha256));
    const one = await createDojoServer({ db, provider, nextMatchSeed: () => 56 });
    hosts.push(one);
    const { token } = await api(one)("auth/guest", {}, "POST", 201);
    const client = api(one, token);
    const pick = async (name: string) => {
      const deck = await seedDeck(
        client,
        provider.presets.find((d) => d.id === name)!,
      );
      return { deckId: deck.id, revision: deck.revision };
    };
    const { matchId } = await client(
      "matches/mirror",
      {
        A: await pick("cs1-5c-grass-metal"),
        B: await pick("cs1-5c-lightning"),
        requestId: randomUUID(),
        catalogNamespace: "package",
        format,
        contentVersion: provider.catalog.contentVersion,
      },
      "POST",
      201,
    );
    const live = play(one, token, matchId);
    const chooser = (await live.view("A")).prompt?.kind === "order" ? "A" : "B";
    await live.act(chooser, { kind: "order", choice: chooser === "A" ? "first" : "second" });
    await live.place("A");
    await live.place("B");
    for (const seat of ["A", "B"] as const) {
      if ((await live.view(seat)).prompt?.kind === "bonus")
        await live.act(seat, { kind: "bonus", count: 0 });
      if ((await live.view(seat)).prompt?.kind === "supplement")
        await live.act(seat, { kind: "supplement", bench: [] });
    }
    await live.act("A", { kind: "pass" });
    const own = (await live.view("B")).view.players.B.hand!;
    await live.act("B", { kind: "trainer", cards: [own.find((c) => c.print === "cn:5231")!.ref] });
    const cost = (await live.view("B")).prompt!;
    expect(cost).toMatchObject({ zone: "hand", exact: 2 });
    await live.act("B", { kind: "select_cards", cards: cost.options.slice(0, 2) });
    const before = (await live.view("B")).prompt!;
    expect(before).toMatchObject({ kind: "select_cards", targetSeat: "A", exact: 1 });
    expect(before.candidates!.length).toBeGreaterThan(before.options.length);
    expect((await live.view("A")).prompt).toBeNull();
    await one.close();
    hosts.pop();
    const two = await createDojoServer({ db: await pg.connect("cold-reader"), provider: sample() });
    hosts.push(two);
    const cold = play(two, token, matchId);
    expect((await cold.view("B")).prompt).toEqual(before);
    const other = await cold.view("A");
    expect(other.prompt).toBeNull();
    for (const c of before.candidates!) expect(JSON.stringify(other)).not.toContain(c.searchRef);
    const oldCount = other.view.players.A.hand!.length;
    const submit = await cold.act("B", { kind: "select_cards", cards: [before.options[0]] });
    expect((await cold.view("A")).view.players.A.hand).toHaveLength(oldCount - 1);
    expect((await api(two, token)(cold.path + "/commands?as=B", submit)).status).toBe(
      "idempotent_replay",
    );
    await api(two, token)(cold.path + "/concede?as=A", {});
    const replay = await api(two, token)(cold.path + "/replay");
    expect(replay.result.winner).toBe("B");
    for (const c of before.candidates!) expect(JSON.stringify(replay)).not.toContain(c.searchRef);
  } finally {
    for (const h of hosts) await h.close();
    await pg.close();
  }
}, 90000);
