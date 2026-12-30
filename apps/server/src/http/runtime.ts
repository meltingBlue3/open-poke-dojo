import Fastify, { LogController, type FastifyRequest, type FastifyLoggerOptions } from "fastify";
import { z } from "zod";

export function runtimePolicy(env: NodeJS.ProcessEnv) {
  const production = env.NODE_ENV === "production";
  const value = env.CORS_ORIGIN;
  if (value === undefined && !production) return { production, allows: () => true };
  // Require serialized HTTP(S) origins. Never interpret configuration as a
  // pattern or infer the public origin from client or proxy headers.
  const origins = (value ?? "").split(",").map((s) => s.trim());
  for (const origin of origins) {
    const url = URL.parse(origin);
    if (
      !url ||
      !["http:", "https:"].includes(url.protocol) ||
      url.origin !== origin ||
      origin.includes("*")
    )
      throw new Error("CORS_ORIGIN requires exact HTTP(S) origins");
  }
  const allowed = new Set(origins);
  return {
    production,
    allows: (origin: string | undefined) => origin === undefined || allowed.has(origin),
  };
}

// Fastify's default diagnostic for this case interpolates the raw URL even
// with its automatic request logging disabled.
class SafeLogController extends LogController {
  override headersAlreadySent(_error: Error, req: FastifyRequest) {
    req.log.warn("headers_already_sent");
  }
}

export function httpServer(production: boolean, stream?: FastifyLoggerOptions["stream"]) {
  const app = Fastify({
    // The application uses configured origins and no forwarded client identity.
    trustProxy: false,
    requestIdHeader: false,
    logController: new SafeLogController({ disableRequestLogging: true }),
    logger: production
      ? {
          ...(stream ? { stream } : {}),
          serializers: {
            req: (req) => ({ method: req.method }),
            res: (res) => ({ statusCode: res.statusCode }),
            err: () => ({ type: "Error", message: "Request refused", stack: "" }),
          },
        }
      : false,
  });
  app.addHook("onSend", async (_req, reply, payload) => {
    reply
      .header("X-Content-Type-Options", "nosniff")
      .header("X-Frame-Options", "DENY")
      .header("Referrer-Policy", "strict-origin-when-cross-origin")
      .header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
      .header("Cross-Origin-Resource-Policy", "same-site")
      .header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    if (production) {
      reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    return payload;
  });
  app.setErrorHandler((err, _, reply) => {
    const status =
      err instanceof Error && ["DECK_CHANGED", "START_CONFLICT"].includes(err.message)
        ? 409
        : err instanceof z.ZodError
          ? 400
          : ((err as { statusCode?: number }).statusCode ?? 500);
    const error =
      status === 429 ? "Too many requests" : status === 401 ? "Unauthorized" : "Request refused";
    reply.code(status).send({ error });
  });
  if (production) {
    app.addHook("onResponse", async (req, res) => {
      const fields = {
        method: req.method,
        route: req.routeOptions.url ?? "unmatched",
        statusCode: res.statusCode,
        elapsedMs: Math.round(res.elapsedTime),
      };
      if (res.statusCode >= 500) req.log.error(fields, "request_failed");
      else req.log.info(fields, "request_completed");
    });
  }
  return app;
}
