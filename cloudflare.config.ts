import { defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/worker/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "mouse-troll",
    domains: ["pi.gg"],
    workersDev: true,
    compatibilityDate: "2026-12-01",
    entrypoint,
    exports: {
      Room: exports.durableObject({ storage: "sqlite" }),
      PromptInbox: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
