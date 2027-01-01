import { execFileSync } from "node:child_process";
import { open } from "node:fs/promises";
import { isCardPrintId } from "@open-poke-dojo/cards/print-id";
import { join } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const proxyTarget = process.env.VITE_PROXY_TARGET || "http://127.0.0.1:3001";
const COMMIT_SHA_RE = /^[0-9a-f]{7,40}$/i;

function normalizeCommitSha(raw: string | undefined): string {
  const trimmed = raw?.trim().toLowerCase() ?? "";
  return COMMIT_SHA_RE.test(trimmed) ? trimmed : "";
}

function resolveGitCommit(env: Record<string, string>): string {
  const fromEnv = normalizeCommitSha(process.env.VITE_GIT_COMMIT || env.VITE_GIT_COMMIT);
  if (fromEnv) return fromEnv;
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: import.meta.dirname,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const fromGit = normalizeCommitSha(head);
    if (fromGit) return fromGit;
  } catch {
    // Clean archives (such as git archive) contain no .git directory.
  }
  return normalizeCommitSha(process.env.GITHUB_SHA || env.GITHUB_SHA);
}

function buildMetaPlugin(commit: string): Plugin {
  return {
    name: "dojo-build-meta",
    transformIndexHtml() {
      if (!commit) return [];
      return [
        {
          tag: "meta",
          attrs: { name: "app-commit", content: commit },
          injectTo: "head",
        },
      ];
    },
  };
}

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
  const gitCommit = resolveGitCommit(env);
  const define: Record<string, string> = {
    "import.meta.env.VITE_GIT_COMMIT": JSON.stringify(gitCommit),
  };
  if (directory) {
    define["import.meta.env.VITE_CARD_ART_ROOT"] = JSON.stringify("/card-art");
  }
  return {
    define,
    plugins: [
      react(),
      tailwindcss(),
      buildMetaPlugin(gitCommit),
      directory ? localCardArt(directory) : false,
    ],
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
