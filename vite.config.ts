import { spawn } from "node:child_process";
import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";

const share = process.env.PIGG_SHARE === "1";

export default defineConfig({
  server: share ? {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    allowedHosts: ["dev.pi.gg"],
  } : {},
  plugins: [
    cloudflare(),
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
