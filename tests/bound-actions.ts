import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import type { createRehearsalCoordinator, OpeningRequest } from "../apps/server/src/index.js";
import { user, target } from "./bound-fixture.js";

type Game = ReturnType<typeof createRehearsalCoordinator>;
export function payload(game: Game, id: string) {
  return async (seat: "A" | "B", value: unknown) => {
    const { envelope: e } = await game.view(id, user, seat);
    const command = {
      matchId: id,
      commandId: randomUUID(),
      ...(e.prompt
        ? {
            expectedPromptGeneration: e.prompt.generation,
            payload: { type: "decision", decision: value },
          }
        : { actionToken: e.actionToken, payload: { type: "action", action: value } }),
    };
    expect((await game.submit(id, user, seat, command)).status).toBe("accepted");
    return command;
  };
}
export async function openSealed(game: Game, input: OpeningRequest) {
  const { matchId: id } = await game.start(user, input);
  const send = payload(game, id);
  await send("A", { kind: "order", choice: "first" });
  const placement = async (seat: "A" | "B") => {
    const p = (await game.view(id, user, seat)).envelope.prompt!;
    return { kind: "placement", active: p.options[0], bench: [] };
  };
  const other = await placement("B");
  const peer = (await game.view(id, user, "B")).envelope;
  const publicView = (await game.spectate(id, "guest")).envelope;
  await send("A", await placement("A"));
  expect((await game.view(id, user, "B")).envelope).toEqual(peer);
  expect((await game.spectate(id, "guest")).envelope).toEqual(publicView);
  return { id, game, other, send };
}

export async function recoverInProcess(connectionString: string, id: string) {
  // Only the private DSN travels through the child environment. The child
  // reads installed runtime packages and returns a projected view only.
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {createDatabase} from "./packages/database/dist/index.js";
    import {createRehearsalCoordinator} from "./apps/server/dist/index.js";
    const db=await createDatabase({connectionString:process.env.OPD_ISOLATED_TEST_DSN});
    const game=createRehearsalCoordinator(db,JSON.parse(process.env.OPD_TEST_REGISTRY));
    try {
      await game.recoverAllActive();
      console.log(JSON.stringify((await game.view(process.env.OPD_TEST_MATCH,"trainer","A")).envelope));
    } finally {await game.close();await db.close()}
  `,
    ],
    {
      windowsHide: true,
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([k]) => !/^PG|^OPD_|DATABASE_URL/iu.test(k)),
        ),
        OPD_ISOLATED_TEST_DSN: connectionString,
        OPD_TEST_REGISTRY: JSON.stringify(target),
        OPD_TEST_MATCH: id,
      },
    },
  );
  return JSON.parse(stdout);
}
