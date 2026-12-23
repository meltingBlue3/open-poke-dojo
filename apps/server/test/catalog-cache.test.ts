import { expect, test } from "vitest";
import { createDojoServer } from "../src/app.js";
import { verificationProvider } from "../src/content.js";
import { sample } from "./sample.js";

test("only successful public representations revalidate; tags cannot cross paths or formats", async () => {
  const s = await createDojoServer({ provider: await verificationProvider() });
  try {
    const get = (url: string, tag?: string) =>
      s.app.inject({ method: "GET", url, ...(tag ? { headers: { "if-none-match": tag } } : {}) });
    const manifest = await get("/api/catalog");
    const standard = await get("/api/catalog/formats/standard/prints"),
      expanded = await get("/api/catalog/formats/expanded/prints");
    const tags = [manifest, standard, expanded].map((r) => String(r.headers.etag));
    expect(new Set(tags).size).toBe(3);
    expect(manifest.json().formatRevisions.standard).toBe(standard.json().formatRevision);
    for (const tag of [tags[1]!, tags[1]!.slice(2), '"another", ' + tags[1], "*"]) {
      const r = await get("/api/catalog/formats/standard/prints", tag);
      expect(r.statusCode).toBe(304);
      expect(r.body).toBe("");
      expect(r.headers.etag).toBe(tags[1]);
      expect(r.headers["cache-control"]).toBe("public, no-cache, must-revalidate");
    }
    expect((await get("/api/catalog", tags[0])).statusCode).toBe(304);
    expect((await get("/api/catalog/formats/standard/prints", tags[2])).statusCode).toBe(200);
    expect((await get("/api/catalog/formats/expanded/prints", tags[0])).statusCode).toBe(200);
    const head = await s.app.inject({
      method: "HEAD",
      url: "/api/catalog",
      headers: { "if-none-match": tags[0]! },
    });
    expect(head.statusCode).toBe(304);
    for (const [url, code] of [
      ["/api/decks", 401],
      ["/api/catalog/formats/era-missing/prints", 404],
      ["/api/catalog/formats/missing/prints", 400],
      ["/api/health", 200],
    ] as const) {
      const r = await get(url, "*");
      expect(r.statusCode).toBe(code);
      expect(r.headers["cache-control"]).toBe("no-store");
      expect(r.headers.etag).toBeUndefined();
    }
  } finally {
    await s.close();
  }
});

test("even a replacement using the same display version invalidates the manifest and selected profile", async () => {
  const tags: string[] = [];
  for (const changed of [false, true]) {
    const s = await createDojoServer({ provider: sample("same-version", changed) });
    try {
      for (const [i, path] of ["/api/catalog", "/api/catalog/formats/standard/prints"].entries()) {
        const r = await s.app.inject({
          method: "GET",
          url: path,
          ...(changed ? { headers: { "if-none-match": tags[i]! } } : {}),
        });
        expect(r.statusCode).toBe(200);
        expect(r.headers.etag).toBeDefined();
        if (changed) expect(r.headers.etag).not.toBe(tags[i]);
        else tags.push(String(r.headers.etag));
      }
    } finally {
      await s.close();
    }
  }
});
