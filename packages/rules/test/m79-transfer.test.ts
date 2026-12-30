import { expect, test } from "vitest";
import { restoreMatch, readMatch, queryEffectiveEnergyUnits } from "@open-poke-dojo/engine";
import { basic, observers } from "./duel.js";
import {
  testGame,
  G,
  attach,
  pass,
  hit,
  source,
  dummy,
  prompt,
  host,
  check,
  pick,
  special,
} from "./m71-fixture.js";

const user = basic("controller", {
  attacks: ["active", "board"].map((zone) => ({
    id: zone,
    name: zone,
    cost: [],
    damage: 10,
    a5Effect: [{ kind: "behavior", id: "std.transfer-opponent-" + zone }],
  })),
});
const protectedHost = basic("shield", { protections: { preventAttackEffects: true } });
const opponent = basic("opponent");
const tamper = check((s, g) => {
  for (const patch of [{ from: s.players.A.active!.id }, { card: "A:0" }, { extra: 1 }]) {
    const copy = structuredClone(s);
    const step = copy.stack.at(-1)!.stepState;
    if (step?.kind !== "behavior") throw Error("missing persisted transfer");
    Object.assign(step.data, patch);
    expect(restoreMatch(copy, g.config, g.scripts).status).not.toBe("restored");
  }
});
test.each([false, true])(
  "a transfer between opposing hosts keeps the card, units and owner, granular=%s",
  (granular) => {
    let old = "";
    const g = testGame(
      [user],
      [
        pass,
        attach(special),
        pass,
        hit("active"),
        check((s, g) => {
          old = s.players.B.active!.attachments[0]!.id;
          for (const o of observers.slice(1))
            expect(JSON.stringify(readMatch(s, o, g.scripts))).not.toContain("searchRef");
        }),
        prompt((p) => {
          expect(p).toMatchObject({ zone: "attachment", min: 1, max: 1 });
          expect(p.candidates?.[0]?.owner).toBe("B");
          return { kind: "select_cards", cards: p.options.map(String) };
        }),
        tamper,
        host(1),
      ],
      { granular, B: [opponent, dummy, opponent, special], bench: { B: [1, 2] } },
    );
    const { active, bench } = g.s.players.B;
    expect(active!.attachments).toHaveLength(0);
    expect(bench[0]!.attachments).toHaveLength(0);
    const a = bench[1]!.attachments[0]!;
    expect(a).toMatchObject({ card: "B:3", role: "special_energy", host: bench[1]!.id });
    expect(a.id).not.toBe(old);
    expect(queryEffectiveEnergyUnits(g.s, bench[1]!)).toHaveLength(3);
    expect(
      g.s.events.flatMap((e) => (e.type === "attached" ? [[e.originZone, e.targetSlot]] : [])),
    ).toEqual([
      ["hand", "active"],
      ["attachment", "bench"],
    ]);
  },
);
test("board mode can move a benched Energy to the rival Active, active-only cannot", () => {
  const g = testGame(
    [user],
    [pass, attach(G, 1), pass, hit("active"), pass, hit("board"), pick(), host()],
    { B: [opponent, dummy, G], bench: { B: [1] } },
  );
  expect(g.s.players.B.active!.attachments[0]!.card).toBe("B:2");
  expect(g.s.events.filter((e) => e.type === "attached").at(-1)).toMatchObject({
    targetSlot: "active",
    originZone: "attachment",
  });
});
test.each([true, false])(
  "protection at either end leaves the source intact, source=%s",
  (atSource) => {
    const g = testGame([user], [pass, attach(G), pass, hit("active"), pick(), host()], {
      B: atSource ? [protectedHost, opponent, G] : [opponent, protectedHost, G],
      bench: { B: [1] },
    });
    expect(g.s.players.B.active!.damageCounters).toBe(1);
    expect(g.s.players.B.active!.attachments).toHaveLength(1);
    expect(g.s.players.B.bench[0]!.attachments).toHaveLength(0);
    expect(g.s.events.filter((e) => e.type === "effectBlocked")).toHaveLength(1);
  },
);
test("no source or no distinct destination ends without an empty decision", () => {
  for (const bench of [[], [1]]) {
    const g = testGame([user], [pass, ...(bench.length ? [] : [attach(G)]), pass, hit("board")], {
      B: [opponent, dummy, G],
      bench: { B: bench },
    });
    expect(g.s.current).toBe("B");
    expect(g.s.players.B.active!.damageCounters).toBe(1);
  }
});
test("host restrictions are checked after the transfer and discard to the original owner", () => {
  const e = source("GC-001707");
  const g = testGame([user], [pass, attach(e), pass, hit("active"), pick(), host()], {
    B: [basic("火箭队的甲"), dummy, e],
    bench: { B: [1] },
  });
  expect(g.s.players.B.active!.attachments).toHaveLength(0);
  expect(g.s.players.B.bench[0]!.attachments).toHaveLength(0);
  expect(g.s.players.B.discard).toEqual(["B:2"]);
  expect(g.s.players.A.discard).toHaveLength(0);
});

test("an effect cannot transfer a rival card to the controller's board", () => {
  const id = "probe.cross-owner";
  const attacker = basic("cross", {
    attacks: [{ id, name: id, cost: [], damage: 0, a5Effect: [{ kind: "behavior", id }] }],
  });
  const g = testGame([attacker], [pass, attach(G), pass], {
    B: [dummy, G],
    scripts: [
      {
        id,
        effectExecute({ s, ops }) {
          const from = s.players.B.active!,
            to = s.players.A.active!;
          ops.board.transfer(
            { seat: "B", id: from.id },
            { seat: "A", id: to.id },
            from.attachments[0]!.card,
          );
        },
      },
    ],
  });
  expect(() => g.act({ kind: "attack", attack: id })).toThrow("invalid energy transfer");
  expect(g.s.players.B.active!.attachments[0]!.card).toBe("B:1");
  g.audit();
});
