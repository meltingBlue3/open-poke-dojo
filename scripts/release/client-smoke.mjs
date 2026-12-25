import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
const [phase, origin, version, presetDirectory, stateFile] = process.argv.slice(2);
const expectedDeck = statSync(presetDirectory).isDirectory()
  ? JSON.parse(
      readFileSync(
        presetDirectory +
          "/" +
          readdirSync(presetDirectory)
            .filter((name) => name.endsWith(".json"))
            .sort()[0],
      ),
    )
  : JSON.parse(readFileSync(presetDirectory)).presets[0];
assert.ok(expectedDeck, "The smoke release requires one checked 60-card preset");
const api = async (route, body, token) => {
  const response = await fetch(origin + "/api/" + route, {
    method: body ? "POST" : "GET",
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.ok(response.ok, route + ": HTTP " + response.status);
  return response.json();
};
assert.deepEqual(await api("health"), { ok: true, driver: "pg" });
const catalog = await api("catalog");
assert.equal(catalog.contentVersion, version);
assert.equal(catalog.catalogNamespace, "package");
assert.equal(catalog.cards, undefined);
const format = expectedDeck.format;
const base = "catalog/formats/" + format;
const requested = expectedDeck.cards.map((entry) => entry.printId);
const scoped = await api(base + "/lookup?ids=" + requested.join(","));
assert.equal(scoped.format, format);
assert.equal(scoped.contentVersion, catalog.contentVersion);
assert.ok(
  expectedDeck.cards.every(({ printId }) => scoped.cards[printId]?.formats.includes(format)),
);
const page = await api(base + "/prints?limit=12&availability=all");
assert.equal(page.rows.length, Math.min(12, page.total));
assert.equal(page.browseRevision, catalog.browseRevision);
assert.equal(!!page.nextCursor, page.total > 12);
// Drive real setup/turn commands through the same player API; no injected state or RNG.
// An accepted pass proves the match has left setup, and later replay verifies the durable log.
function setupDecision(prompt, seat) {
  switch (prompt.kind) {
    case "order":
      return { kind: "order", choice: "first" };
    case "placement":
      return { kind: "placement", active: String(prompt.options[0]), bench: [] };
    case "bonus":
      return { kind: "bonus", count: 0 };
    case "supplement":
      return { kind: "supplement", bench: [] };
    case "rps":
      return { kind: "rps", sign: seat === "A" ? "rock" : "scissors" };
    default:
      throw Error("Unexpected setup prompt: " + prompt.kind);
  }
}
const seatView = (matchId, token, seat) =>
  api("matches/" + matchId + "/view?as=" + seat, null, token);
async function advanceMatch(matchId, token, attackId) {
  let passed = 0,
    accepted = 0,
    attacked = false,
    last;
  for (let i = 0; i < 100 && (passed < 2 || (attackId && !attacked)); i++) {
    let acted = false;
    for (const seat of ["A", "B"]) {
      const { envelope } = await seatView(matchId, token, seat);
      if (!envelope.prompt && !envelope.legalActions.length) continue;
      const selected =
        !attacked && attackId
          ? (envelope.legalActions.find((a) => a.kind === "attack" && a.attack === attackId) ??
            envelope.legalActions.find((a) => a.kind === "attach" && a.target === 0))
          : undefined;
      const command = {
        matchId,
        commandId: randomUUID(),
        ...(envelope.prompt
          ? {
              expectedPromptGeneration: envelope.prompt.generation,
              payload: { type: "decision", decision: setupDecision(envelope.prompt, seat) },
            }
          : {
              actionToken: envelope.actionToken,
              payload: {
                type: "action",
                action: selected ?? envelope.legalActions.find((a) => a.kind === "pass"),
              },
            }),
      };
      assert.ok(command.payload.decision || command.payload.action, "Expected legal pass/decision");
      const receipt = await api("matches/" + matchId + "/commands?as=" + seat, command, token);
      assert.equal(receipt.status, "accepted");
      if (command.payload.action?.kind === "pass") passed++;
      if (command.payload.action?.kind === "attack") attacked = true;
      last = { seat, command };
      accepted++;
      acted = true;
      break;
    }
    if (!acted) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(passed >= 2, "Failed to reach midmatch");
  if (attackId) assert.ok(attacked, "Synthetic stress match did not execute its damage attack");
  assert.ok(accepted >= 5);
  console.log("Committed midmatch commands:", accepted);
  return last;
}
async function snapshot(matchId, token) {
  return Promise.all(
    ["A", "B"].map(async (seat) => {
      const { envelope, faces } = await seatView(matchId, token, seat);
      assert.ok(envelope.view.turn >= 2);
      assert.equal(envelope.view.players[seat === "A" ? "B" : "A"].hand, null);
      return { view: envelope.view, faces };
    }),
  );
}
async function recover(state) {
  assert.deepEqual(await snapshot(state.matchId, state.token), state.seats);
  const { seat, command } = state.last;
  const duplicate = await api(
    "matches/" + state.matchId + "/commands?as=" + seat,
    command,
    state.token,
  );
  assert.equal(duplicate.status, "idempotent_replay");
  assert.deepEqual(await snapshot(state.matchId, state.token), state.seats);
}
const storeState = (body) =>
  writeFileSync(stateFile, JSON.stringify(body), { mode: 0o600, flag: "wx" });

if (phase === "recover") {
  const state = JSON.parse(readFileSync(stateFile));
  await recover(state);
  console.log("Recovered committed midmatch and duplicate receipt, active rules:", version);
} else if (phase === "finish" || phase === "replay") {
  const state = JSON.parse(readFileSync(stateFile));
  const path = "matches/" + state.matchId;
  if (phase === "finish") {
    await recover(state);
    await api(path + "/concede?as=B", {}, state.token);
  }
  // The replay endpoint independently verifies the engine replay and its saved evidence.
  const replay = await api(path + "/replay", null, state.token);
  assert.equal(replay.matchMeta.matchId, state.matchId);
  assert.equal(replay.matchMeta.contentVersion, state.contentVersion);
  assert.equal(replay.matchMeta.status, "ended");
  assert.equal(replay.matchMeta.reason, "concede");
  assert.equal(replay.result.matchId, state.matchId);
  assert.equal(replay.result.winner, "A");
  assert.ok(Array.isArray(replay.events));
  // Opening/pass-only matches legitimately have no projected public rule events.
  // The scale fixture must also contain a damaging attack (and a nonempty replay).
  if (state.clonedPrintId) {
    assert.ok(replay.events.some((e) => e.type === "damage" && e.D6 > 0));
    assert.ok(replay.result.stats.totalDamage > 0);
  }
  if (phase === "finish") {
    writeFileSync(stateFile + ".replay", JSON.stringify(replay), { mode: 0o600, flag: "wx" });
  } else {
    assert.deepEqual(replay, JSON.parse(readFileSync(stateFile + ".replay")));
  }
  console.log("Verified deterministic terminal replay, active rules:", version);
} else if (phase === "scale") {
  assert.ok(
    catalog.formats.includes("expanded"),
    "Missing explicitly synthetic all-prints profile",
  );
  assert.equal(catalog.formats.length, 36);
  const endpoint = "catalog/formats/expanded/prints?availability=playable&limit=48";
  const queries = await Promise.all(Array.from({ length: 8 }, () => api(endpoint)));
  assert.ok(queries.every((p) => p.total === 21696 && p.rows.length === 48));
  const { token } = await api("auth/guest", {});
  // Exercise a generated definition, not only preserved original cards. A legal
  // four-Basic / 56-basic-Energy roster guarantees access to Energy after normal
  // setup; no seeded RNG, forced hand, or private-state injection is needed.
  const expanded = "catalog/formats/expanded";
  const original = await api(expanded + "/lookup?ids=" + requested.join(","));
  const energy = expectedDeck.cards.find(
    ({ printId }) => original.cards[printId].category === "energy" && original.cards[printId].basic,
  );
  assert.ok(energy, "Checked preset lacks basic energy");
  const attribute = original.cards[energy.printId].attribute;
  const synthetic = await api(
    endpoint + "&category=energy&attributes=" + attribute + "&q=SYNTHETIC",
  );
  const look = await api(
    expanded + "/lookup?ids=" + synthetic.rows.map((r) => r.printId).join(","),
  );
  const clone = synthetic.rows.find((r) => r.printId >= 1e9 && look.cards[r.printId]?.basic);
  assert.ok(clone, "Missing generated basic energy");
  const attacker = Object.values(original.cards).find(
    (c) =>
      c.category === "pokemon" &&
      c.basic &&
      c.attacksSummary.some(
        (a) => a.damage > 0 && a.damage <= 30 && a.cost.length === 1 && a.cost[0] === attribute,
      ),
  );
  assert.ok(attacker, "Frozen benchmark seed lacks the small one-Energy attacker");
  const attackId = attacker.attacksSummary.find(
    (a) => a.damage > 0 && a.damage <= 30 && a.cost.length === 1 && a.cost[0] === attribute,
  ).id;
  const cards = [
    { printId: attacker.printId, count: 4 },
    { printId: clone.printId, count: 56 },
  ];
  const deck = await api("decks", { cards, format: "expanded", name: expectedDeck.name }, token);
  const pick = { deckId: deck.id, revision: deck.revision };
  const started = performance.now();
  const { matchId } = await api(
    "matches/mirror",
    {
      A: pick,
      B: pick,
      format: "expanded",
      requestId: "synthetic-scale-fresh-match",
      catalogNamespace: "package",
      contentVersion: version,
    },
    token,
  );
  const last = await advanceMatch(matchId, token, attackId);
  const seats = await snapshot(matchId, token);
  assert.ok(
    seats.some((s) => s.faces[clone.printId]),
    "Generated Energy must appear in an active seat view",
  );
  assert.ok(
    seats.every((s) => Object.keys(s.faces).length <= new Set(cards.map((p) => p.printId)).size),
  );
  // In addition to the public view, check the exact frozen opening record
  // independently in disposable PostgreSQL without exposing private evidence to clients.
  storeState({
    token,
    matchId,
    seats,
    last,
    clonedPrintId: clone.printId,
    contentVersion: version,
  });
  console.log(
    "Real PostgreSQL full synthetic rules release:",
    JSON.stringify({
      definitions: 9378,
      prints: 21696,
      formats: catalog.formats.length,
      matchAndMidmatchMs: Math.round(performance.now() - started),
    }),
  );
} else if (phase === "before") {
  const index = await (await fetch(origin)).text();
  assert.match(index, /id="root"/);
  assert.equal(await (await fetch(origin + "/practice/example")).text(), index);
  const asset = index.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(asset);
  assert.match((await fetch(origin + asset)).headers.get("content-type"), /javascript/);
  for (const variant of ["thumbs", "webp"]) {
    const image = await fetch(origin + "/card-art/" + variant + "/1.webp");
    assert.equal(image.status, 200);
    assert.match(image.headers.get("content-type"), /image\/webp/);
    assert.equal(Buffer.from(await image.arrayBuffer()).toString("ascii", 8, 12), "WEBP");
  }
  for (const path of [
    "/assets/missing.js",
    "/card-art/unknown.txt",
    "/card-art/webp/2.webp",
    "/api/missing",
  ]) {
    assert.equal((await fetch(origin + path)).status, 404);
  }
  const transport = await fetch(origin + "/socket.io/?EIO=4&transport=polling", {
    headers: { origin },
  });
  assert.equal(transport.status, 200);
  const packet = await transport.text();
  assert.equal(packet[0], "0");
  assert.ok(JSON.parse(packet.slice(1)).upgrades.includes("websocket"));
  // Exercise an actual WSS upgrade through the same origin, not just Engine.IO polling.
  const ws = new WebSocket(
    origin.replace(/^https:/, "wss:") + "/socket.io/?EIO=4&transport=websocket",
  );
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error("WebSocket handshake timeout")), 5000);
      ws.onmessage = ({ data }) => {
        clearTimeout(timeout);
        if (typeof data === "string" && data[0] === "0" && JSON.parse(data.slice(1)).sid) resolve();
        else reject(Error("Unexpected Engine.IO open packet"));
      };
      ws.onerror = () => {
        clearTimeout(timeout);
        reject(Error("WebSocket upgrade failed"));
      };
    });
  } finally {
    ws.close();
  }
  const { token, profile } = await api("auth/guest", {});
  const { cards, format, name } = expectedDeck;
  const { id: deckId, revision } = await api("decks", { cards, format, name }, token);
  const pick = { deckId, revision };
  const intent = {
    A: pick,
    B: pick,
    format,
    requestId: "release-smoke",
    catalogNamespace: "package",
    contentVersion: version,
  };
  const { matchId } = await api("matches/mirror", intent, token);
  const last = await advanceMatch(matchId, token);
  storeState({
    token,
    trainerId: profile.trainerId,
    intent,
    matchId,
    seats: await snapshot(matchId, token),
    last,
    initialTotal: page.total,
    contentVersion: version,
  });
} else if (phase === "after") {
  const state = JSON.parse(readFileSync(stateFile));
  const { token, trainerId, intent, matchId, initialTotal } = state;
  assert.equal((await api("auth/me", null, token)).profile.trainerId, trainerId);
  await recover(state);
  assert.equal(page.total, initialTotal + 21696);
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      api(base + "/prints?availability=catalog_only&limit=48&q=" + (500000 + i)),
    ),
  );
  for (const [i, result] of results.entries()) {
    assert.ok(result.rows.length <= 48);
    assert.ok(
      result.rows.some((r) => r.printId === 500000 + i && r.availability === "catalog_only"),
    );
  }
  assert.deepEqual((await api(base + "/lookup?ids=500000")).cards, {});
  console.log(
    "Synthetic browse under active PostgreSQL match: records=21696, concurrent searches=8; scoped match and frozen faces unchanged.",
  );
  assert.equal((await api("matches/mirror", intent, token)).matchId, matchId);
} else throw Error("Unexpected rehearsal phase");
console.log("Verified extracted release:", phase, "restart");
