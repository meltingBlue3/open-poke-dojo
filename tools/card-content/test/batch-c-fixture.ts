import { readFileSync } from "node:fs";
import { type MatchState as S } from "@open-poke-dojo/engine";
import { readPackage, sha256 } from "../src/index.js";
import { act, answer, hand, submit } from "./match.js";
import { starter } from "./batch-fixture.js";

export const batch = readPackage(
  readFileSync(new URL("../../../content/packages/cn-standard-7.2-c.json", import.meta.url)),
  sha256,
);
export const start = starter(batch.profiles.standard!, "cn:19584");
export const tool = (s: S, print: string, target = 0) =>
  act(s, { kind: "tool", card: hand(s, s.current, print), target });
export const stadium = (s: S, print: string) =>
  act(s, { kind: "stadium", card: hand(s, s.current, print) });
export const choose = (s: S, index = 0) => answer(s, s.current, { kind: "resolve", index });
export const auto = (s: S) =>
  submit(s, {
    commandId: "auto-" + s.commitVersion,
    actorSeat: "system",
    expectedCommitVersion: s.commitVersion,
    payload: { type: "auto_continue" },
  });
export const lastDamage = (s: S) => s.events.findLast((e) => e.type === "damage")?.trace;
