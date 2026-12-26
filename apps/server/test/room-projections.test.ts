import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { createDojoServer } from "../src/app.js";
import { sample } from "./sample.js";
import { owner, play } from "./mirror.js";
import * as visibility from "../../../packages/engine/src/visibility/projector.js";
import { api } from "./helpers.js";
import * as engine from "@open-poke-dojo/engine";

// Instrument the real reducer and protocol imports together, with no stubbed projections.
vi.mock("@open-poke-dojo/engine", () => import("../../../packages/engine/src/index.js"));
vi.mock("@open-poke-dojo/protocol", () => import("../../../packages/protocol/src/index.js"));

it("projects once per role per committed step, including broadcast, token issuance and repeat reads", async () => {
  const server = await createDojoServer({ provider: sample(), nextMatchSeed: () => 425 });
  const start = vi.spyOn(engine, "openMatch");
  const spy = vi.spyOn(visibility, "project");
  try {
    const { client, token, input } = await owner(server);
    const { matchId: id } = await client("matches/mirror", input, "POST", 201);
    const delta = start.mock.results.at(-1)!.value as ReturnType<typeof engine.openMatch>;
    if (delta.status !== "candidate") throw Error(delta.status);
    const initial = structuredClone(delta.views);
    const live = play(server, token, id);
    const { coordinator } = server;
    const opening = await coordinator.repo.getMatchRecord(id);
    const user = opening!.seatAUserId;
    const inspect = async () => {
      await coordinator.publish(id);
      const a = await live.view("A"),
        b = await live.view("B");
      const watcher = (await coordinator.view(id, user, true)).envelope;
      expect(watcher.view.players.A.hand).toBeNull();
      expect(watcher.view.players.B.hand).toBeNull();
      expect(watcher.actionToken).toBeUndefined();
      return [a.view, b.view, watcher.view];
    };
    let version = -1;
    async function count() {
      const views = await inspect();
      const current = (await coordinator.repo.getHead(id))!.commitVersion;
      expect(
        spy.mock.calls.map(([, role]) => (role.role === "player" ? role.seat : role.role)),
      ).toEqual(
        Array.from({ length: current - version }, () => [
          "A",
          "B",
          "spectator",
          "public_replay",
        ]).flat(),
      );
      version = current;
      spy.mockClear();
      return views;
    }
    await count();
    const sent = await live.act("A", { kind: "order", choice: "first" });
    const open = await count();
    await live.place("A");
    const sealed = await count();
    expect(sealed[1]).toEqual(open[1]);
    expect(sealed[2]).toEqual(open[2]);
    await live.place("B");
    await count();
    const path = live.path + "/commands?as=A";
    expect((await api(server, token)(path, sent)).status).toBe("idempotent_replay");
    expect((await api(server, token)(path, { ...sent, commandId: randomUUID() })).status).toBe(
      "rejected",
    );
    await count();
    await live.act("A", { kind: "pass" });
    const hot = await count();
    await coordinator.recoverMatch(id);
    spy.mockClear();
    expect(await count()).toEqual(hot);
    await coordinator.concede(id, "B");
    expect(spy).toHaveBeenCalledTimes(4);
    expect(delta.views).toEqual(initial);
  } finally {
    spy.mockRestore();
    start.mockRestore();
    await server.close();
  }
});
