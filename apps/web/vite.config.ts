import { createReadStream } from "node:fs";
import { join } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const proxyTarget = process.env.VITE_PROXY_TARGET || "http://127.0.0.1:3001";

function localCardArt(directory: string): Plugin {
  return {
    name: "dojo-local-card-art",
    configureServer(server) {
      server.middlewares.use("/card-art", (req, res, next) => {
        const match = /^\/(thumbs|webp)\/([0-9]+\.webp)$/.exec(req.url ?? "");
        if (!match || (req.method !== "GET" && req.method !== "HEAD")) return next();
        const stream = createReadStream(join(directory, match[1]!, match[2]!));
        stream.on("error", () => {
          res.statusCode = 404;
          res.end();
        });
        stream.on("open", () => {
          res.setHeader("Content-Type", "image/webp");
          res.setHeader("Cache-Control", "private, max-age=3600");
          stream.pipe(res);
        });
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, import.meta.dirname, "");
  const directory =
    command === "serve" &&
    (mode === "development" || mode === "verification") &&
    !env.VITE_CARD_ART_ROOT &&
    !env.VITE_CARD_ART_BASE_URL &&
    env.OPD_CARD_ART_DIR;
  return {
    ...(directory
      ? { define: { "import.meta.env.VITE_CARD_ART_ROOT": JSON.stringify("/card-art") } }
      : {}),
    plugins: [react(), tailwindcss(), directory ? localCardArt(directory) : false],
    server: {
      port: 5173,
      strictPort: false,
      proxy: {
        "/api": {
          target: proxyTarget,
          changeOrigin: true,
        },
        "/socket.io": {
          target: proxyTarget,
          changeOrigin: true,
          ws: true,
        },
      },
    },
    preview: {
      port: 4173,
    },
  };
});
