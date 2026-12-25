// Copied next to a generated review manifest. Test the compiled draft using
// actual engine declarations, not a second interpreter of the compiled nodes.
// The expectation is pinned to the independently extracted source parameters.
import assert from "node:assert/strict";

const permutation = () => Array.from({ length: 60 }, (_, i) => i);
const neutralId = 2;
const energyId = (attribute) => attribute + 10;

function config(def, units, damage) {
  let prefix = "isolated.";
  while (def.gameplayId.startsWith(prefix) || def.definitionId.startsWith(prefix))
    prefix += "fixture.";
  const neutral = {
    gameplayId: prefix + "neutral",
    definitionId: prefix + "neutral.v1",
    name: "Isolated neutral target",
    category: "pokemon",
    basic: true,
    stage: "basic",
    attribute: 11,
    hp: Math.max(300, damage + 100),
    retreat: 0,
    weakness: null,
    resistance: null,
    abilities: [],
    attacks: [],
  };
  const entries = [
    [1, def],
    [neutralId, neutral],
    ...[...new Set([1, ...units])].map((attribute) => [
      energyId(attribute),
      {
        gameplayId: prefix + "energy." + attribute,
        definitionId: prefix + "energy." + attribute + ".v1",
        name: "Isolated energy " + attribute,
        category: "energy",
        basic: true,
        provides: [attribute],
      },
    ]),
  ];
  const filler = (count) => Array(count).fill(energyId(1));
  const initialEnergy = units.slice(0, 5).map(energyId);
  const deckA = [
    1,
    neutralId,
    ...initialEnergy,
    ...filler(5 - initialEnergy.length),
    ...filler(6), // S5 prizes; do not bury energy needed on later turns.
    ...units.slice(5).map(energyId),
  ];
  return {
    matchId: "isolated-effect",
    rules: {
      version: "isolated",
      firstTurn: { attack: false, supporter: false },
      deckSize: 60,
      benchSize: 5,
      prizeCount: 6,
      copyLimit: 4,
    },
    content: {
      version: "isolated",
      prints: Object.fromEntries(
        entries.map(([id, d]) => [id, { printId: id, gameplayId: d.gameplayId }]),
      ),
      definitions: Object.fromEntries(entries.map(([, d]) => [d.gameplayId, d])),
    },
    decks: {
      A: [...deckA, ...filler(60 - deckA.length)],
      B: [neutralId, neutralId, ...filler(58)],
    },
    // Retain a sleep or burn at the immediate checkup with one tails.
    random: { version: "scripted-tape-v1", tape: [true, permutation(), permutation(), false] },
  };
}

function submit(engine, state, seat, payload) {
  const input = {
    actorSeat: seat,
    commandId: "case-" + state.commitVersion,
    ...(payload.type === "decision"
      ? { expectedPromptGeneration: state.observerPromptSeq[seat] }
      : { expectedCommitVersion: state.commitVersion }),
    payload,
  };
  const result = engine.advanceMatch(state, input);
  assert.equal(result.status, "candidate");
  return result.state;
}

function ready(engine, cfg, units) {
  let state = engine.createMatch(cfg).state;
  const answer = (seat, decision) => {
    state = submit(engine, state, seat, { type: "decision", decision });
  };
  const act = (action) => {
    state = submit(engine, state, state.current, { type: "action", action });
  };
  answer("A", { kind: "order", choice: "first" });
  for (const seat of ["A", "B"]) {
    const [active, bench] = engine.handRefs(state, seat);
    answer(seat, { kind: "placement", active, bench: [bench] });
  }
  for (const [index, attribute] of units.entries()) {
    if (index) {
      act({ kind: "pass" });
      act({ kind: "pass" });
    }
    const handIndex = state.players.A.hand.findIndex(
      (id) => state.instances[id].printId === energyId(attribute),
    );
    assert.ok(handIndex >= 0);
    act({ kind: "attach", card: engine.handRefs(state, "A")[handIndex], target: 0 });
  }
  // A is the starting player; avoid falsely failing on the opening turn lock.
  if (state.turn === 1) {
    act({ kind: "pass" });
    act({ kind: "pass" });
  }
  return state;
}

function checkZones(before, after, effect) {
  const draws = [],
    discards = [];
  for (const seat of ["A", "B"]) {
    const expected = before.players[seat];
    const deck = [...expected.deck],
      hand = [...expected.hand],
      discard = [...expected.discard];
    if (effect?.id === "L14" && seat === "A") {
      const cards = deck.splice(0, effect.count);
      hand.push(...cards);
      draws.push(...cards.map((card) => ({ type: "draw", seat, source: "effect", card })));
    }
    if (effect?.id === "L21" && seat === (effect.side === "self" ? "A" : "B")) {
      const cards = deck.splice(0, effect.count);
      discard.push(...cards);
      discards.push(...cards);
    }
    // The attack returns priority to B; its start-of-turn draw is not an effect.
    if (seat === "B") {
      assert.ok(deck.length);
      hand.push(deck.shift());
    }
    assert.deepEqual(after.players[seat].deck, deck);
    assert.deepEqual(after.players[seat].hand, hand);
    assert.deepEqual(after.players[seat].discard, discard);
    assert.deepEqual(after.players[seat].prizes, expected.prizes);
    assert.equal(after.players[seat].deckEpoch, expected.deckEpoch);
    assert.deepEqual(after.players[seat].lostZone, expected.lostZone);
  }
  const events = after.events.slice(before.events.length);
  assert.deepEqual(
    events.filter((e) => e.type === "draw" && e.source === "effect"),
    draws,
  );
  assert.deepEqual(
    events.filter((e) => e.type === "cardsDiscarded").flatMap((e) => e.cards),
    discards,
  );
  assert.equal(
    events.some((e) => e.type === "deckShuffled"),
    false,
  );
}

function checkBoard(before, after, damage, template) {
  const condition = template?.id === "L07" ? template.condition : null;
  const expected = {
    poison: condition === "poison" ? 1 : null,
    burn: condition === "burn" ? 2 : null,
    exclusive: ["sleep", "confusion"].includes(condition) ? condition : null,
  };
  const { active } = after.players.B;
  assert.deepEqual(
    {
      poison: active.conditions.poison?.counters ?? null,
      burn: active.conditions.burn?.counters ?? null,
      exclusive: active.conditions.exclusive?.kind ?? null,
    },
    expected,
  );
  if (condition === "sleep") {
    assert.equal(active.conditions.exclusive.coinsRequired, 1);
    assert.equal(active.conditions.exclusive.headsRequired, 1);
  }
  if (condition === "confusion") assert.equal(active.conditions.exclusive.selfDamageCounters, 3);
  const extraCounters = expected.poison ?? expected.burn ?? 0;
  assert.equal(active.damageCounters, damage / 10 + extraCounters);
  assert.equal(active.id, before.players.B.active.id);
  assert.deepEqual(active.attachments, before.players.B.active.attachments);
  assert.deepEqual(after.players.A.active, before.players.A.active);
  for (const seat of ["A", "B"])
    assert.deepEqual(after.players[seat].bench, before.players[seat].bench);
  const damageEvents = after.events.slice(before.events.length).filter((e) => e.type === "damage");
  // A zero-damage text attack may not emit a damage event. It must not hurt.
  if (damage === 0)
    assert.ok(damageEvents.every((e) => e.trace.D6 === 0 && e.target === active.id));
  else
    assert.deepEqual(
      damageEvents.map((e) => [e.target, e.trace.D6]),
      [[active.id, damage]],
    );
}

export function checkEffectCase(engine, def, attack, { given, when, then }, expectedTemplate) {
  assert.equal(def.category, "pokemon");
  assert.equal(attack.id, when.attack);
  if (expectedTemplate) {
    assert.equal(expectedTemplate.revision, 1);
    assert.ok(["L07", "L14", "L21"].includes(expectedTemplate.id));
  }
  const cfg = config(def, given.attachedBasicUnits, then.damage ?? attack.damage);
  const before = ready(engine, cfg, given.attachedBasicUnits);
  const action = { kind: "attack", attack: when.attack };
  const view = engine.readMatch(before, { role: "player", seat: "A" });
  assert.equal(
    view.actions.some((a) => a.kind === "attack" && a.attack === when.attack),
    then.legal,
  );
  const input = {
    actorSeat: "A",
    commandId: "attack-case",
    expectedCommitVersion: before.commitVersion,
    payload: { type: "action", action },
  };
  const result = engine.advanceMatch(before, input);
  if (!then.legal) {
    assert.equal(result.status, "rejected");
    assert.deepEqual(result.events, []);
    assert.deepEqual(result.state, before);
    return;
  }
  assert.equal(result.status, "candidate");
  const after = result.state;
  assert.equal(after.current, "B");
  assert.deepEqual(after.next, { type: "action", seat: "B" });
  assert.equal(after.result, null);
  assert.deepEqual(engine.checkInvariants(after), []);
  assert.equal(result.events.filter((e) => e.type === "attack").length, 1);
  checkZones(before, after, expectedTemplate);
  checkBoard(before, after, then.damage, expectedTemplate);
  assert.equal(engine.replayMatch(cfg, after.inputs, after).status, "verified");
}
