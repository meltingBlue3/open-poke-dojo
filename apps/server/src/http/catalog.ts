import type { FastifyReply, FastifyRequest, FastifyInstance } from "fastify";
import { catalogHash, type BrowseCatalog } from "../catalog/browse.js";

function send(r: FastifyRequest, res: FastifyReply, body: unknown, rev: string) {
  const tag = '"' + rev + '"';
  res.header("ETag", "W/" + tag).header("Cache-Control", "public, no-cache, must-revalidate");
  const header = r.headers["if-none-match"];
  if (
    header?.trim() === "*" ||
    (typeof header === "string" &&
      header.split(",").some((v) => [tag, "W/" + tag].includes(v.trim())))
  )
    return res.code(304).send();
  return res.send(body);
}

export function catalogRoutes(app: FastifyInstance, browse: BrowseCatalog) {
  const revision = catalogHash(["manifest", browse.manifest]);
  app.get("/api/catalog", (r, res) => send(r, res, browse.manifest, revision));
  for (const [path, read] of [
    ["prints", browse.page],
    ["lookup", browse.lookup],
  ] as const)
    app.get<{ Params: { format: string } }>("/api/catalog/formats/:format/" + path, (r, res) => {
      const body = read(r.params.format, r.query);
      // Bind validators to the selected query (even empty pages) and complete representation.
      // Only bounded public responses are hashed, never the full corpus or a player deck.
      return send(r, res, body, catalogHash([path, r.query, body]));
    });
}
