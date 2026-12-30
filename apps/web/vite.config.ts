import { open } from "node:fs/promises";
import { isCardPrintId } from "@open-poke-dojo/cards/print-id";
import { join } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const proxyTarget = process.env.VITE_PROXY_TARGET || "http://127.0.0.1:3001";

function localCardArt(directory: string): Plugin {
  return {
    name: "dojo-local-card-art",
    configureServer(server) {
      server.middlewares.use("/card-art", async (req, res, next) => {
        const match =
          /^\/(thumbs|webp)\/(cn|en|ja)\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})\.webp$/u.exec(
            req.url ?? "",
          );
        if (
          !match ||
          !isCardPrintId(match[2] + ":" + match[3]) ||
          (req.method !== "GET" && req.method !== "HEAD")
        ) {
          res.statusCode = 404;
          res.end();
          return;
        }
        const [, variant, locale, slug] = match;
        const file = slug + ".webp";
        try {
          const handle = await open(join(directory, variant!, locale!, file)).catch(
            (error: NodeJS.ErrnoException) => {
              if (error.code !== "ENOENT" || locale !== "cn") throw error;
              return open(join(directory, variant!, file));
            },
          );
          res.setHeader("Content-Type", "image/webp");
          res.setHeader("Cache-Control", "private, max-age=3600");
          if (req.method === "HEAD") {
            await handle.close();
            res.end();
          } else handle.createReadStream().on("error", next).pipe(res);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") return next(error);
          res.statusCode = 404;
          res.end();
        }
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, import.meta.dirname, "");
  const directory =
    command === "serve" &&
    !env.VITE_CARD_ART_ROOT &&
    !env.VITE_CARD_ART_BASE_URL &&
    env.OPD_CARD_ART_DIR;
  return {
    ...(directory
      ? { define: { "import.meta.env.VITE_CARD_ART_ROOT": JSON.stringify("/card-art") } }
      : {}),
    plugins: [react(), tailwindcss(), directory ? localCardArt(directory) : false],
    server: {
      host: true,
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
      host: true,
      port: 4173,
    },
  };
});
