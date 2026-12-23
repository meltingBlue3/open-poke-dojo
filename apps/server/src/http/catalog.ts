import { createHash } from "node:crypto";
import type { FastifyReply, FastifyRequest, FastifyInstance } from "fastify";
import { FormatSchema } from "@open-poke-dojo/protocol";
import type { Platform } from "../persistence/platform.js";

// Hash only public representations; authoring evidence and player records cannot enter a cache.
const revision = (body: unknown) => createHash("sha256").update(JSON.stringify(body)).digest("hex");

function send(r: FastifyRequest, res: FastifyReply, body: unknown, rev: string) {
  // Weak validators also identify equivalent representations after proxy compression.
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

export function catalogRoutes(app: FastifyInstance, store: Platform) {
  // The provider is immutable for this server's lifetime. Do the O(public faces) work
  // once, never while handling a conditional GET. Don't retain a second copy of faces.
  const formatRevisions = Object.fromEntries(
    store.catalog.formats.map((format) => [format, revision(store.catalogForFormat(format))]),
  );
  const manifest = { ...store.catalog, formatRevisions };
  const manifestRevision = revision(manifest);
  app.get("/api/catalog", (r, res) => send(r, res, manifest, manifestRevision));
  app.get<{ Params: { format: string } }>("/api/catalog/formats/:format", (r, res) => {
    const format = FormatSchema.parse(r.params.format);
    const profile = store.catalogForFormat(format); // unknown format stays 404, even for "*"
    const formatRevision = formatRevisions[format]!;
    return send(r, res, { ...profile, formatRevision }, formatRevision);
  });
}
