import type * as Crypto from "node:crypto";
import { expect, test, vi } from "vitest";
import { createDatabase } from "@open-poke-dojo/database";
import { createDojoServer } from "../src/app.js";
import { api, player } from "./helpers.js";
import { sample } from "./sample.js";
import { owner, play } from "./mirror.js";

// Deterministic opening only in tests. Both initial hands contain a Basic.
// A's indices 0, 1 are in hand, 2 is a face-down prize, 3 stays in the deck.
vi.mock("node:crypto", async (importOriginal) => {
  const crypto = await importOriginal<typeof Crypto>();
  return { ...crypto, randomInt: (n: number) => (n === 2 ** 32 ? 425 : crypto.randomInt(n)) };
});
async function search(hit: boolean) {
  const db = await createDatabase();
  let server = await createDojoServer({ provider: sample(), db });
  try {
    const { client, input, token } = await owner(server);
    const watcher = await owner(server);
    const connection = await player(server, await server.listen(0), token);
    const packets: string[] = [];
    for (const socket of server.io.sockets.sockets.values())
      socket.onAnyOutgoing((event, ...args) => packets.push(JSON.stringify([event, ...args])));
    const a = await client(
      "decks",
      {
        name: "search",
        format: "standard",
        cards: [
          { printId: "cn:881", count: 1 },
          { printId: "cn:209", count: hit ? 3 : 1 },
          { printId: "cn:1", count: hit ? 56 : 58 },
        ],
      },
      "POST",
      201,
    );
    const { matchId } = await client(
      "matches/mirror",
      { ...input, A: { deckId: a.id, revision: 1 } },
      "POST",
      201,
    );
    const { act, view, place, path } = play(server, token, matchId);
    await act("A", { kind: "order", choice: "first" });
    const other = await view("B"),
      publicView = await watcher.client(path + "/view");
    packets.length = 0;
    await place("A");
    expect(await view("B")).toEqual(other);
    expect(await watcher.client(path + "/view")).toEqual(publicView);
    expect(packets.join("")).not.toContain('"seat":"B"');
    await place("B");
    const outside = async () =>
      Promise.all(
        [api(server, token)(path + "/view?as=B"), api(server, watcher.token)(path + "/view")].map(
          async (response) => {
            const { envelope } = await response;
            expect(envelope.view.players.A.hand).toBeNull();
            expect(JSON.stringify(envelope)).not.toMatch(
              /candidates|searchRef|seed|commitVersion|intentDigest/,
            );
            const { matchId: _id, timers: _timers, ...visible } = envelope;
            return visible;
          },
        ),
      );
    const snapshots = [await outside()];
    const ball = (await view("A")).view.players.A.hand!.find((c) => c.print === "cn:881")!;
    await act("A", { kind: "trainer", cards: [ball.ref] });
    snapshots.push(await outside());
    const cost = (await view("A")).prompt!;
    const paid = await act("A", { kind: "select_cards", cards: cost.options.slice(0, 2) });
    const search = (await view("A")).prompt!;
    expect(search.zone).toBe("deck");
    expect(search.options).toHaveLength(hit ? 1 : 0);
    expect(packets.join("")).toContain("battle:changed");
    expect(packets.join("")).not.toMatch(/battle:view|candidates|searchRef|"hand"/);
    snapshots.push(await outside());
    await watcher.client(path + "/commands?as=A", paid, "POST", 403);
    connection.socket.close();
    await server.close();
    server = await createDojoServer({ provider: sample("sample-2", true), db });
    const cold = play(server, token, matchId),
      user = api(server, token);
    expect((await user(path + "/commands?as=A", paid)).status).toBe("idempotent_replay");
    expect((await cold.view("A")).prompt).toEqual(search);
    expect((await cold.view("A")).view.players.A.discard).toHaveLength(2);
    const restored = await api(server, watcher.token)(path + "/view");
    expect(restored.faces["cn:209"]).toMatchObject({
      name: "伊布",
      hp: 60,
      attacksSummary: [{ text: "冻结的招式说明" }],
    });
    expect(JSON.stringify(restored)).not.toMatch(/candidates|searchRef|新版本/);
    expect(await outside()).toEqual(snapshots.at(-1));
    const finish = await cold.act("A", { kind: "select_cards", cards: [] });
    expect((await user(path + "/commands?as=A", finish)).status).toBe("idempotent_replay");
    snapshots.push(await outside());
    const terminal: string[] = [];
    const tab = await player(server, await server.listen(0), token);
    for (const socket of server.io.sockets.sockets.values())
      socket.onAnyOutgoing((event, ...args) => terminal.push(JSON.stringify([event, ...args])));
    await user(path + "/concede?as=B", {});
    expect(terminal.join("")).toContain("battle:result");
    expect(terminal.join("")).not.toMatch(/battle:changed|battle:view|"hand"|searchRef/);
    tab.socket.close();
    const replay = await api(server, watcher.token)(path + "/replay");
    expect(replay.events.filter((e: { type: string }) => e.type === "deckShuffled")).toHaveLength(
      1,
    );
    return { snapshots, events: replay.events };
  } finally {
    await server.close();
    await db.close();
  }
}
test("private zero-choice searches with and without a target stay indistinguishable after a package change", async () => {
  expect(await search(true)).toEqual(await search(false));
});
