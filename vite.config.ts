import { spawn } from "node:child_process";
import { localPrompts } from "./src/prompt-queue.ts";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";

const local = loadEnv("development", process.cwd(), "TANKS_");
const share = process.env.PIGG_SHARE === "1";

// Only the dev server and its local Worker share this per-process credential.
const adminKey = crypto.randomUUID();
const admin: Plugin = {
  name: "local-game-master",
  apply: "serve",
  enforce: "pre",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      delete req.headers["x-room-key"];
      if (req.url?.split("?")[0] !== "/__room-admin") return next();
      const host = req.headers.host;
      const allowed = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "") &&
        ["localhost", "127.0.0.1", "[::1]"].some(h => host === h + ":" + req.socket.localPort) &&
        req.headers.origin === "http://" + host && req.method === "POST" &&
        req.headers["x-game-master"] === "1" &&
        !Object.keys(req.headers).some(k => k === "forwarded" || k.startsWith("x-forwarded-") || k.startsWith("cf-"));
      if (!allowed) {
        res.writeHead(403).end();
        return;
      }
      req.headers["x-room-key"] = adminKey;
      next();
    });
  },
};

export default defineConfig(({ command, isPreview }) => ({
  server: {
    headers: { "X-Frame-Options": "DENY" },
    ...(share ? {
      host: "127.0.0.1",
      port: 5174,
      strictPort: true,
      allowedHosts: ["dev.pi.gg"],
    } : {}),
  },
  plugins: [
    admin,
    localPrompts(local.TANKS_CODEX_THREAD, local.TANKS_REVIEW_KEY, local.TANKS_INBOX === "production"),
    cloudflare({
      persistState: !process.env.NODE_TEST_CONTEXT,
      inspectorPort: process.env.NODE_TEST_CONTEXT ? false : undefined,
      config(config) {
        if (command !== "serve" || isPreview) return config;
        const worker = config.worker;
        return { ...config, worker: { ...worker, env: { ...worker.env,
          LOCAL_ROOM_KEY: { type: "text", value: adminKey },
        } } };
      },
    }),
    share && {
      name: "pigg-tunnel",
      configureServer(server) {
        const http = server.httpServer;
        if (!http) return;
        http.once("listening", () => {
          const tunnel = spawn("cloudflared", ["tunnel", "--config", "tunnel.yml", "run"], {
            stdio: "inherit",
          });
          tunnel.on("error", error => server.config.logger.error(error.message));
          const stop = () => { tunnel.kill(); };
          process.once("exit", stop);
          http.once("close", stop);
          tunnel.once("close", () => {
            process.off("exit", stop);
            http.off("close", stop);
          });
        });
      },
    },
  ],
}));
