import { expect, test } from "vitest";
import {
  advanceMatch,
  checkInvariants,
  createMatch,
  handRefs,
  queryEffectiveMaxHP,
  replayMatch,
  restoreMatch,
  type Action,
  type CardDefinition,
  type CardDefinitionId,
  type Decision,
  type GameplayCardId,
  type MatchConfig,
  type MatchState,
  type SeatId,
} from "../src/index.js";

const id = (name: string) => ({
  name,
  gameplayId: name as GameplayCardId,
  definitionId: name as CardDefinitionId,
});
const basic = {
  category: "pokemon" as const,
  basic: true,
  hp: 100,
  attribute: 11 as const,
  weakness: null,
  resistance: null,
  retreat: 0,
  abilities: [],
  attacks: [],
  staticModifiers: [{ kind: "tool_limit" as const, scope: "self" as const, limit: 2 }],
};
const defs: CardDefinition[] = [
  {
    ...id("attacker"),
    ...basic,
    attacks: [
      {
        id: "strip",
        name: "Strip",
        damage: 30,
        cost: [],
        preDamageEffect: [
          {
            kind: "remove_field_card",
            scope: "opponent_active",
            all: true,
            targets: ["pokemon_tool"],
            destination: "discard",
          },
        ],
      },
    ],
  },
  { ...id("defender"), ...basic },
  { ...id("protected"), ...basic, protections: { preventAttackEffects: true } },
  {
    ...id("armor"),
    category: "trainer",
    subtype: "pokemon_tool",
    requires: "none",
    effect: [],
    staticModifiers: [{ kind: "damage_in", scope: "self", delta: -20 }],
  },
  {
    ...id("health"),
    category: "trainer",
    subtype: "pokemon_tool",
    requires: "none",
    effect: [],
    staticModifiers: [{ kind: "max_hp", scope: "self", delta: 30 }],
  },
  { ...id("energy"), category: "energy", basic: true, provides: [1] },
];

function act(s: MatchState, action: Action) {
  const next = advanceMatch(s, {
    actorSeat: s.current,
    commandId: "v" + s.commitVersion,
    expectedCommitVersion: s.commitVersion,
    payload: { type: "action", action },
  });
  if (next.status !== "candidate") throw Error("action " + next.status);
  return next.state;
}
function answer(s: MatchState, seat: SeatId, decision: Decision) {
  const next = advanceMatch(s, {
    actorSeat: seat,
    commandId: "v" + s.commitVersion,
    expectedPromptGeneration: s.observerPromptSeq[seat],
    payload: { type: "decision", decision },
  });
  if (next.status !== "candidate") throw Error("decision " + next.status);
  return next.state;
}
function open(protectedHost: boolean) {
  const deck = (opening: string[]) => [
    ...opening,
    ...Array<string>(60 - opening.length).fill("cn:6"),
  ];
  const permutation = Array.from({ length: 60 }, (_, i) => i);
  const cfg: MatchConfig = {
    matchId: "m52b-tools",
    rules: {
      version: "test",
      benchSize: 5,
      deckSize: 60,
      copyLimit: 4,
      prizeCount: 6,
      granular: false,
    },
    content: {
      version: "test",
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
      prints: Object.fromEntries(
        defs.map((d, i) => [
          "cn:" + (i + 1),
          { printId: "cn:" + (i + 1), gameplayId: d.gameplayId },
        ]),
      ),
    },
    decks: {
      A: deck(["cn:1", "cn:2", "cn:5"]),
      B: deck([protectedHost ? "cn:3" : "cn:2", "cn:2", "cn:4", "cn:5", "cn:5"]),
    },
    random: { version: "scripted-tape-v1", tape: [true, permutation, permutation] },
  };
  let s = createMatch(cfg).state;
  s = answer(s, "A", { kind: "order", choice: "first" });
  for (const seat of ["A", "B"] as const) {
    const refs = handRefs(s, seat);
    s = answer(s, seat, { kind: "placement", active: refs[0]!, bench: [refs[1]!] });
  }
  return s;
}

test.each([
  [0, false],
  [1, false],
  [2, false],
  [2, true],
] as const)(
  "removes exactly %i enemy active Tools before damage, respecting protection=%s",
  (count, protectedHost) => {
    let s = open(protectedHost);
    s = act(s, { kind: "tool", card: handRefs(s, "A")[0]!, target: 0 });
    s = act(s, { kind: "pass" });
    const refs = handRefs(s, "B");
    s = act(s, { kind: "tool", card: refs[2]!, target: 1 });
    for (let i = 0; i < count; i++)
      s = act(s, { kind: "tool", card: handRefs(s, "B")[0]!, target: 0 });
    s = act(s, { kind: "pass" });
    const active = s.players.B.active!;
    expect(active.attachments).toHaveLength(count);
    expect(queryEffectiveMaxHP(s, active)).toBe(count === 2 ? 130 : 100);
    s = act(s, { kind: "attack", attack: "strip" });
    expect(s.players.B.active?.attachments).toHaveLength(protectedHost ? count : 0);
    expect(s.players.B.bench[0]?.attachments).toHaveLength(1);
    expect(s.players.A.active?.attachments).toHaveLength(1);
    expect(s.players.B.discard).toHaveLength(protectedHost ? 0 : count);
    expect(queryEffectiveMaxHP(s, s.players.B.active!)).toBe(protectedHost ? 130 : 100);
    expect(s.events.findLast((e) => e.type === "damage")?.trace.D6).toBe(protectedHost ? 10 : 30);
    expect(checkInvariants(s)).toEqual([]);
    expect(restoreMatch(JSON.parse(JSON.stringify(s)), s.config).status).toBe("restored");
    expect(replayMatch(s.config, s.inputs, s).status).toBe("verified");
  },
);
