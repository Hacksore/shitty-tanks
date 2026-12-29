import { spawn } from "node:child_process";
import { localPrompts } from "./src/prompt-queue.ts";
import { defineConfig, loadEnv } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";

const local = loadEnv("development", process.cwd(), "TANKS_");
const share = process.env.PIGG_SHARE === "1";

export default defineConfig({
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
    localPrompts(local.TANKS_CODEX_THREAD, local.TANKS_REVIEW_KEY, local.TANKS_INBOX === "production"),
    cloudflare({ persistState: !process.env.NODE_TEST_CONTEXT }),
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
});
