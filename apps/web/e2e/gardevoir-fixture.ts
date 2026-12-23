import { fileURLToPath } from "node:url";
import { test } from "@playwright/test";
import { preview } from "vite";
import { createDojoServer, verificationProvider } from "../../server/dist/index.js";

// Only this scenario needs an exact deal. Keep the real server, rules and Web
// client; other browser tests and ordinary matches retain their own randomness.
export const gardevoirTest = test.extend<{ dealURL: string }>({
  dealURL: async ({ playwright: _playwright }, use) => {
    // 1013: A starts with two Ralts, Rare Candy, Ultra Ball and two Psychic
    // Energy; B can attach three Energy to its Active Flutter Mane.
    const api = await createDojoServer({
      provider: await verificationProvider(),
      nextMatchSeed: () => 1013,
    });
    try {
      const target = await api.listen(0);
      const web = await preview({
        root: fileURLToPath(new URL("..", import.meta.url)),
        configFile: false,
        preview: {
          host: "127.0.0.1",
          port: 0,
          proxy: { "/api": { target }, "/socket.io": { target, ws: true } },
        },
      });
      try {
        const address = web.httpServer.address();
        if (!address || typeof address === "string") throw Error("Missing test Web port");
        await use(`http://127.0.0.1:${address.port}`);
      } finally {
        await web.close();
      }
    } finally {
      await api.close();
    }
  },
});
