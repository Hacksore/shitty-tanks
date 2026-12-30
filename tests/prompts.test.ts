import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { promptQueue } from "../src/prompt-queue.ts";

test("prompts require separate local approval for each selected draft, including after failure", async t => {
  const sent: string[] = [];
  let fail = true;
  const decisions: string[] = [];
  const queue = [{id: "one", text: "first"}, {id: "two", text: "second"}, {id: "three", text: "third"}, {id: "four", text: "fourth"}];
  const server = createServer(promptQueue("test", async (_origin, id, decision, number) => {
    const index = number === undefined ? 0 : queue.findIndex(item => item.id === ["one","two","three","four"][number - 1]);
    if (id) {
      assert.equal(id, queue[index].id);
      decisions.push(decision!);
      queue.splice(index, 1);
    }
    return { first: queue[id ? 0 : index], count: queue.length };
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
  async function request(action: string, text = "", id = "", origin = url, number?: number) {
    const res = await fetch(url, {
      method: "POST", headers: { origin, "content-type": "application/json", "x-tank-prompt": "1" },
      body: JSON.stringify({action, text, id, number}),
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
  assert.equal((await request("approve", "", "three", url, -1)).status, 400);
  assert.equal((await request("approve", "", "two", url, 3)).status, 409);
  assert.equal((await request("approve", "", "three", "https://dev.pi.gg", 3)).status, 403);
  const selected = await request("approve", "substitute", "three", url, 3);
  assert.equal(selected.first.id, "two");
  assert.equal((await request("approve", "", "three", url, 3)).status, 409);
  assert.equal((await request("delete", "", "four", "https://example.org", 4)).status, 403);
  assert.equal((await request("delete", "", "two", url, 4)).status, 409);
  const deleted = await request("delete", "", "four", url, 4);
  assert.equal(deleted.count, 1);
  assert.equal(deleted.first.id, "two");
  assert.equal((await request("delete", "", "four", url, 4)).status, 409);
  assert.equal((await request("reject", "", next.first.id)).count, 0);
  assert.deepEqual(sent, ["first", "third"]);
  assert.deepEqual(decisions, ["approved", "approved", "deleted", "rejected"]);
});
