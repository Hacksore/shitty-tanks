import { DurableObject } from "cloudflare:workers";
import { reviewerFingerprint } from "./reviewer.ts";
import type { Removal, Draft, Snapshot, PromptRecord } from "../protocol.ts";

async function authorized(key: string) {
  if (!/^[a-f0-9]{64}$/.test(key)) return false;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") === reviewerFingerprint;
}

// Only the owner bridge can read private receipts and decide drafts. The Worker never runs Codex.
export class PromptInbox extends DurableObject {
  private sql = this.ctx.storage.sql;
  private lastSubmission = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec("CREATE TABLE IF NOT EXISTS drafts (id TEXT UNIQUE, text TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS decisions (id TEXT PRIMARY KEY, status TEXT NOT NULL)");
    // No backfill. Older drafts were submitted to a private queue.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS prompt_log (
      number INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, text TEXT NOT NULL,
      submittedAt INTEGER NOT NULL, decidedAt INTEGER)`);
  }

  async fetch(request: Request) {
    const statusOnly = (status: number) => new Response(null, { status });
    if (request.method !== "POST" || request.headers.get("Content-Type") !== "application/json") return statusOnly(400);
    const size = Number(request.headers.get("Content-Length"));
    if (!size || size > 25000) return statusOnly(413);
    let body: { action: string; publish?: boolean; number?: number; before?: number; id?: string; text?: string; ids?: string[]; decision?: Removal };
    try {
      body = await request.json();
    } catch { return statusOnly(400); }
    if (!body) return statusOnly(400);
    const before = body.before ?? Number.MAX_SAFE_INTEGER;
    if (!Number.isSafeInteger(before) || before <= 0) return statusOnly(400);
    if (body.action === "log") {
      return Response.json(this.log(before, false), { headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "add") {
      // Old tabs have no public disclosure. Require the updated composer.
      if (body.publish !== true) return statusOnly(400);
      const { text } = body;
      if (typeof text !== "string" || !text.trim() || text.length > 4000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|\p{Bidi_Control}/u.test(text)) return statusOnly(400);
      const ip = request.headers.get("CF-Connecting-IP") ?? "local";
      const now = Date.now();
      for (const [key, until] of this.lastSubmission) if (until <= now) this.lastSubmission.delete(key);
      if (this.lastSubmission.has(ip) || this.count() >= 50) return statusOnly(429);
      const id = crypto.randomUUID();
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("INSERT INTO drafts (id, text) VALUES (?, ?)", id, text.trim());
        this.sql.exec("INSERT INTO prompt_log (id, text, submittedAt) VALUES (?, ?, ?)", id, text.trim(), now);
      });
      this.lastSubmission.set(ip, now + 1500);
      return Response.json({ id }, { status: 201, headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "status") {
      // The submitter holds a random receipt. Never return draft contents or list other IDs.
      const ids = body.ids;
      if (!Array.isArray(ids) || !ids.length || ids.length > 50 ||
          ids.some(id => typeof id !== "string" || id.length !== 36)) return statusOnly(400);
      const params = ids.map(() => "?").join(",");
      const rows = this.sql.exec<{ id: string; status: string }>(
        `SELECT id, status FROM decisions WHERE id IN (${params})
         UNION ALL SELECT id, 'pending' FROM drafts WHERE id IN (${params})`, ...ids, ...ids);
      return Response.json(Object.fromEntries(rows.toArray().map(row => [row.id, row.status])),
        { headers: { "Cache-Control": "no-store" } });
    }
    const token = request.headers.get("Authorization") ?? "";
    if (!token.startsWith("Bearer ") || !await authorized(token.slice(7))) return statusOnly(403);
    const number = body.number;
    if (number !== undefined && (!Number.isSafeInteger(number) || number <= 0)) return statusOnly(400);
    if (body.action === "remove") {
      if (!body.id || this.pending(number)?.id !== body.id) return statusOnly(409);
      const { id, decision } = body;
      if (decision !== "approved" && decision !== "rejected" && decision !== "deleted") return statusOnly(400);
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("DELETE FROM drafts WHERE id = ?", id);
        if (decision === "deleted") {
          this.sql.exec("DELETE FROM prompt_log WHERE id = ?", id);
          return;
        }
        this.sql.exec("INSERT INTO decisions (id, status) VALUES (?, ?)", id, decision);
        this.sql.exec("UPDATE prompt_log SET decidedAt = ? WHERE id = ?", Date.now(), id);
        this.sql.exec(`DELETE FROM prompt_log WHERE id IN
          (SELECT id FROM decisions ORDER BY rowid DESC LIMIT -1 OFFSET 1000)`);
        this.sql.exec("DELETE FROM decisions WHERE rowid IN (SELECT rowid FROM decisions ORDER BY rowid DESC LIMIT -1 OFFSET 1000)");
      });
    } else if (body.action !== "list") return statusOnly(400);
    const first = this.pending(body.action === "list" ? number : undefined);
    const log = body.before !== undefined ? this.log(before, true) : undefined;
    return Response.json({ first, count: this.count(), log } satisfies Snapshot,
      { headers: { "Cache-Control": "no-store" } });
  }

  private log(before: number, owner: boolean) {
    const entries = this.sql.exec<PromptRecord>(`SELECT number, text, submittedAt, decidedAt,
      ${owner ? "prompt_log.id," : ""} COALESCE(status, 'pending') AS status
      FROM prompt_log LEFT JOIN decisions USING (id)
      WHERE number < ? ORDER BY number DESC LIMIT 21`, before).toArray();
    return { entries: entries.slice(0, 20), more: entries.length > 20 };
  }

  private pending(number?: number) {
    if (number !== undefined) {
      return this.sql.exec<Draft>(`SELECT drafts.id, drafts.text FROM drafts
        JOIN prompt_log USING (id) WHERE number = ?`, number).toArray()[0];
    }
    return this.sql.exec<Draft>("SELECT id, text FROM drafts ORDER BY rowid LIMIT 1").toArray()[0];
  }

  private count() {
    return this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM drafts").one().n;
  }
}
