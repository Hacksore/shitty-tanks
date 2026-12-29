import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { promptQueue } from "../src/prompt-queue.ts";

test("prompts require separate local approval in FIFO order, including after failure", async t => {
  const sent: string[] = [];
  let fail = true;
  const decisions: string[] = [];
  const queue = [{id: "one", text: "first"}, {id: "two", text: "second"}];
  const server = createServer(promptQueue("test", async (_origin, id, decision) => {
    if (id) {
      assert.equal(id, queue[0].id);
      decisions.push(decision!);
      queue.shift();
    }
    return { first: queue[0], count: queue.length };
  }, async text => {
    if (fail) throw new Error("simulated CLI failure");
    sent.push(text);
  }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const url = "http://127.0.0.1:" + address.port;
  async function request(action: string, text = "", id = "", origin = url) {
    const res = await fetch(url, {
      method: "POST", headers: { origin, "content-type": "application/json", "x-tank-prompt": "1" },
      body: JSON.stringify({action, text, id}),
    });
    return { status: res.status, ...await res.json() };
  }
  const first = (await request("list")).first;
  assert.equal((await request("add", "replacement")).status, 400);
  assert.equal((await request("list", "", "", "https://dev.pi.gg")).status, 403);
  assert.equal((await request("approve", "", first.id, "https://example.org")).status, 403);
  assert.equal((await request("approve")).status, 409);
  assert.equal((await request("approve", "", first.id)).status, 502);
  assert.deepEqual(sent, []);
  assert.deepEqual(decisions, []);
  fail = false;
  const next = await request("approve", "replacement", first.id);
  assert.equal(next.first.text, "second");
  assert.equal((await request("approve", "", first.id)).status, 409);
  assert.equal((await request("reject", "", next.first.id)).count, 0);
  assert.deepEqual(sent, ["first"]);
  assert.deepEqual(decisions, ["approved", "rejected"]);
});
