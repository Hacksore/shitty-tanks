import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import type { Removal, Snapshot } from "./protocol.ts";

const execute = promisify(execFile);
type Inbox = (origin: string, id?: string, decision?: Removal, number?: number, before?: number) => Promise<Snapshot>;

export function promptQueue(thread: string, inbox: Inbox, send = async (text: string) => {
  await execute("codex", ["queue", "--thread", thread, "--message=" + text, "--resume"],
    { timeout: 30000, maxBuffer: 65536 });
}) {
  let sending = false;
  // If acknowledging delivery fails, retry only the removal, never the command.
  const delivered = new Set<string>();
  return async (req: IncomingMessage, res: ServerResponse) => {
    const finish = (status: number, snapshot?: Snapshot) => {
      res.writeHead(status, { "Cache-Control": "no-store", "Content-Type": "application/json" });
      res.end(JSON.stringify(snapshot ?? {}));
    };
    const host = req.headers.host;
    if (!thread || !host || !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "") ||
        !["localhost", "127.0.0.1", "[::1]"].some(h => host === h + ":" + req.socket.localPort) ||
        req.headers.forwarded || req.headers["x-forwarded-for"] || req.headers["cf-connecting-ip"] ||
        req.method !== "POST" || req.headers.origin !== "http://" + host ||
        req.headers["content-type"] !== "application/json" || req.headers["x-tank-prompt"] !== "1") return finish(403);
    let body = "";
    req.setEncoding("utf8");
    let action, id, number, before;
    try {
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 512) return finish(413);
      }
      ({ action, id, number, before } = JSON.parse(body));
    } catch { return finish(400); }
    if (!["list", "approve", "reject", "delete"].includes(action)) return finish(400);
    for (const value of [number, before]) {
      if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) return finish(400);
    }
    if (sending) return finish(409);
    const origin = "http://" + host;
    const deciding = action !== "list";
    if (deciding) sending = true;
    try {
      const snapshot = await inbox(origin, undefined, undefined, number, deciding ? undefined : before);
      if (!deciding) return finish(200, snapshot);
      const first = snapshot.first;
      if (!first || first.id !== id) return finish(409, snapshot);
      if (action === "delete" && delivered.has(id)) return finish(409);
      if (action === "approve" && !delivered.has(id)) {
        await send(first.text);
        delivered.add(id);
      }
      const removal = delivered.has(id) ? "approved" : action === "delete" ? "deleted" : "rejected";
      const next = await inbox(origin, first.id, removal, number);
      delivered.delete(first.id);
      finish(200, next);
    } catch {
      finish(502);
    } finally {
      if (deciding) sending = false;
    }
  };
}

export function localPrompts(thread: string, key: string, production: boolean): Plugin {
  return {
    name: "local-codex-queue",
    apply: "serve",
    enforce: "pre",
    configureServer(server) {

      server.middlewares.use("/__local-prompts", promptQueue(key ? thread : "", async (origin, id, decision, number, before) => {
        const response = await fetch((production ? "https://pi.gg" : origin) + "/prompts", {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
          body: JSON.stringify({ action: id ? "remove" : "list", id, decision, number, before }),
        });
        if (!response.ok) throw new Error("Inbox unavailable");
        return response.json();
      }));
    },
  };
}
