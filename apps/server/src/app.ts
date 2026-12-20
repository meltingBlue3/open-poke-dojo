import type { DojoServer, DojoServerOptions as ServerOptions } from "./verification-app.js";

export type { DojoServer };
export interface DojoServerOptions extends ServerOptions {
  contentMode?: "formal" | "verification";
}

// Never load the legacy application graph or touch storage on a formal start.
// Bound matches are available only through the trusted rehearsal coordinator.
export async function createDojoServer(options: DojoServerOptions = {}): Promise<DojoServer> {
  if (options.contentMode !== "verification") throw Error("NO_APPROVED_CONTENT");
  const { createVerificationServer } = await import("./verification-app.js");
  return createVerificationServer(options);
}
