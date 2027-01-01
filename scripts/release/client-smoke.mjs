import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const [phase, origin, contentFile, stateFile] = process.argv.slice(2);
const content = JSON.parse(readFileSync(contentFile));
const release = JSON.parse(readFileSync(resolve(contentFile, "../../release.json")));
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
assert.equal(catalog.contentVersion, content.version);
assert.equal(catalog.catalogNamespace, "package");
assert.equal(catalog.cards, undefined);
const format = content.presets[0].format;
const base = "catalog/formats/" + format;
const requested = content.presets[0].cards.map((entry) => entry.printId);
const scoped = await api(base + "/lookup?ids=" + requested.join(","));
assert.equal(scoped.format, format);
assert.equal(scoped.contentVersion, catalog.contentVersion);
assert.ok(
  content.presets[0].cards.every(({ printId }) => scoped.cards[printId]?.formats.includes(format)),
);
const page = await api(base + "/prints?limit=12&availability=all");
assert.equal(page.rows.length, 12);
assert.equal(page.browseRevision, catalog.browseRevision);
assert.ok(page.nextCursor);
if (phase === "before") {
  const index = await (await fetch(origin)).text();
  assert.match(index, /id="root"/);
  const commitMeta = index.match(
    /<meta\s+name="app-commit"\s+content="([0-9a-f]{40})"\s*\/?>/,
  )?.[1];
  assert.equal(commitMeta, release.commit);
  assert.equal(await (await fetch(origin + "/practice/example")).text(), index);
  const asset = index.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(asset);
  assert.match((await fetch(origin + asset)).headers.get("content-type"), /javascript/);
  for (const variant of ["thumbs", "webp"]) {
    const image = await fetch(origin + "/card-art/" + variant + "/cn/1.webp");
    assert.equal(image.status, 200);
    assert.match(image.headers.get("content-type"), /image\/webp/);
    assert.equal(Buffer.from(await image.arrayBuffer()).toString("ascii", 8, 12), "WEBP");
  }
  for (const path of [
    "/assets/missing.js",
    "/card-art/unknown.txt",
    "/card-art/webp/cn/2.webp",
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
  const smokeEmail = `smoke-${Date.now()}@dojo.example`;
  const { token, profile } = await api("auth/register", {
    email: smokeEmail,
    password: "smoke-password-123",
  });
  const { cards, format, name } = content.presets[0];
  const { id: deckId, revision } = await api("decks", { cards, format, name }, token);
  const pick = { deckId, revision };
  const intent = {
    A: pick,
    B: pick,
    format,
    requestId: "release-smoke",
    catalogNamespace: "package",
    contentVersion: content.version,
  };
  const { matchId } = await api("matches/mirror", intent, token);
  const { envelope, faces } = await api("matches/" + matchId + "/view?as=B", null, token);
  writeFileSync(
    stateFile,
    JSON.stringify({
      token,
      trainerId: profile.trainerId,
      intent,
      matchId,
      view: envelope.view,
      faces,
      initialTotal: page.total,
    }),
    { mode: 0o600, flag: "wx" },
  );
} else if (phase === "after") {
  const { token, trainerId, intent, matchId, view, faces, initialTotal } = JSON.parse(
    readFileSync(stateFile),
  );
  assert.equal((await api("auth/me", null, token)).profile.trainerId, trainerId);
  const resumed = await api("matches/" + matchId + "/view?as=B", null, token);
  assert.deepEqual(resumed.envelope.view, view);
  assert.deepEqual(resumed.faces, faces);
  assert.equal(page.total, initialTotal + 21696);
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      api(base + "/prints?availability=catalog_only&limit=48&q=" + (500000 + i)),
    ),
  );
  for (const [i, result] of results.entries()) {
    assert.ok(result.rows.length <= 48);
    assert.ok(
      result.rows.some(
        (r) => r.printId === "cn:" + (500000 + i) && r.availability === "catalog_only",
      ),
    );
  }
  assert.deepEqual((await api(base + "/lookup?ids=cn:500000")).cards, {});
  console.log(
    "Synthetic browse under active PostgreSQL match: records=21696, concurrent searches=8; scoped match and replay faces unchanged.",
  );
  assert.equal((await api("matches/mirror", intent, token)).matchId, matchId);
} else throw Error("Expected before or after");
console.log("Verified extracted release:", phase, "restart");
