import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";
import type { Update } from "../src/protocol.ts";

test("only local same-origin host requests can administer a live room", { timeout: 15000 }, async t => {
  const server = await createServer({ server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
  await server.listen();
  const origin = new URL(server.resolvedUrls!.local[0]).origin;
  const socket = new WebSocket(origin.replace("http:", "ws:") + "/socket?room=arena");
  t.after(async () => {
    socket.close();
    await server.close();
  });
  function next(type: "welcome" | "match") {
    return new Promise<Extract<Update, {type: "welcome" | "match"}>>(resolve => {
      function receive(event: MessageEvent) {
        const update: Update = JSON.parse(event.data);
        if (update.type !== type) return;
        socket.removeEventListener("message", receive);
        resolve(update);
      }
      socket.addEventListener("message", receive);
    });
  }
  const welcome = await next("welcome");
  function post(action: string, headers = {}, method = "POST") {
    return fetch(origin + "/__room-admin?room=arena&action=" + action, {
      method, headers: { "x-game-master": "1", ...headers },
    }).then(r => r.status);
  }
  assert.equal(await post("end"), 403);
  assert.equal(await post("end", { origin: "https://dev.pi.gg" }), 403);
  assert.equal(await post("end", { origin, "cf-connecting-ip": "192.0.2.1" }), 403);
  assert.equal(await post("end", { origin, "x-forwarded-host": "localhost" }), 403);
  assert.equal(await post("end", { origin }, "GET"), 403);
  assert.equal(await post("reset&map=4", { origin }), 400);
  assert.equal(await post("bots&team=2&mode=frozen", { origin }), 400);
  assert.equal(await post("bots&team=1&mode=unknown", { origin }), 400);
  const bots = next("match");
  assert.equal(await post("bots&team=1&mode=frozen", { origin }), 204);
  assert.deepEqual((await bots).match.botModes, ["active", "frozen"]);
  const reset = next("match");
  assert.equal(await post("reset&map=2", { origin }), 204);
  const round = await reset;
  assert.equal(round.type, "match");
  assert.ok(round.restarted);
  assert.equal(round.match.map.index, 2);
  assert.deepEqual(round.match.botModes, ["active", "frozen"]);
  assert.ok(round.players.some(p => p.id === welcome.players[0].id));
  assert.deepEqual(round.match.alive, [5, 5]);
  assert.equal(await post("fill&enabled=false"), 403);
  assert.equal(await post("fill&enabled=maybe", { origin }), 400);
  const disabled = next("match");
  assert.equal(await post("fill&enabled=false", { origin }), 204);
  const solo = await disabled;
  assert.equal(solo.match.botsEnabled, false);
  assert.equal(solo.match.map.index, 2);
  assert.deepEqual(solo.match.alive, [1, 0]);
  assert.equal(solo.players.length, 1);

  const joined = next("match");
  const peer = new WebSocket(socket.url);
  t.after(() => peer.close());
  assert.deepEqual((await joined).match.alive, [1, 1]);
  const watching = next("match");
  socket.send("spectate");
  assert.deepEqual((await watching).match.alive, [0, 1]);
  const playing = next("match");
  socket.send("volt");
  assert.deepEqual((await playing).match.alive, [1, 1]);
  const left = next("match");
  peer.close();
  assert.deepEqual((await left).match.alive, [1, 0]);

  const humans = next("match");
  assert.equal(await post("reset&map=1", { origin }), 204);
  assert.equal((await humans).players.length, 1);
  const enabled = next("match");
  assert.equal(await post("fill&enabled=true", { origin }), 204);
  const full = await enabled;
  assert.deepEqual(full.match.alive, [5, 5]);
  assert.equal(full.players.filter(p => p.bot).length, 9);
  assert.deepEqual(full.match.botModes, ["active", "frozen"]);
  const ended = next("match");
  assert.equal(await post("end", { origin }), 204);
  assert.equal((await ended).match.phase, "over");
  assert.equal(await post("end", { origin }), 409);
});
