import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { DojoServer } from "../src/app.js";
import { api, seedDeck } from "./helpers.js";
export async function owner(server: DojoServer) {
  const { token } = await api(server)("auth/guest", {}, "POST", 201);
  const client = api(server, token);
  const template = server.provider.catalog.presets.find((d) => d.cards.length === 2)!;
  const plain = await seedDeck(client, template);
  const pick = { deckId: plain.id, revision: plain.revision };
  const input = {
    requestId: randomUUID(),
    catalogNamespace: "package",
    contentVersion: "sample-1",
    format: "standard",
    A: pick,
    B: pick,
    spectators: true,
  };
  return { token, client, input };
}

export function play(server: DojoServer, token: string, matchId: string) {
  const path = "matches/" + matchId;
  const request = api(server, token);
  const view = async (seat: "A" | "B"): Promise<BattleViewEnvelope> =>
    (await request(path + "/view?as=" + seat)).envelope;
  const act = async (seat: "A" | "B", value: object) => {
    const e = await view(seat);
    const command = {
      matchId,
      commandId: randomUUID(),
      ...(e.prompt
        ? {
            expectedPromptGeneration: e.prompt.generation,
            payload: { type: "decision", decision: value },
          }
        : { actionToken: e.actionToken, payload: { type: "action", action: value } }),
    };
    expect((await request(path + "/commands?as=" + seat, command)).status).toBe("accepted");
    return command;
  };
  const place = async (seat: "A" | "B") =>
    act(seat, { kind: "placement", active: (await view(seat)).prompt!.options[0], bench: [] });
  return { path, act, place, view };
}
