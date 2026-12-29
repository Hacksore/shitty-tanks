import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";
import { capacity, type Update } from "../src/protocol.ts";

test("rooms sync, isolate players, enforce capacity and release seats", { timeout: 30000 }, async t => {
  const server = await createServer({ server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
  await server.listen();
  const sockets: WebSocket[] = [];
  t.after(async () => {
    for (const socket of sockets) socket.close();
    await server.close();
  });
  const base = server.resolvedUrls!.local[0].replace(/^http/, "ws");

  function join(room = "test") {
    const socket = new WebSocket(base + "socket?room=" + room);
    sockets.push(socket);
    return new Promise<{ socket: WebSocket; update: Update }>((resolve, reject) => {
      socket.addEventListener("error", () => reject(new Error("Upgrade failed")), { once: true });
      socket.addEventListener("message", event => resolve({
        socket, update: JSON.parse(event.data),
      }), { once: true });
    });
  }

  function waitFor(socket: WebSocket, matches: (update: Update) => boolean) {
    return new Promise<void>(resolve => {
      function receive(event: MessageEvent) {
        if (!matches(JSON.parse(event.data))) return;
        socket.removeEventListener("message", receive);
        resolve();
      }
      socket.addEventListener("message", receive);
    });
  }

  const first = await join();
  assert.equal(first.update.type, "welcome");
  const second = await join();
  assert.equal(second.update.type, "welcome");
  const id = second.update.id;
  assert.match(id, /^[1-9]\d*$/);
  assert.equal(second.update.players.length, 2);
  assert.notEqual(id, first.update.id);
  const moved = waitFor(first.socket, u => u.type === "move" &&
    u.players.some(p => p.id === id && p.x === 0.25 && p.y === 1));
  second.socket.send("[0.25,1]");
  second.socket.send("[4,-1]");
  await moved;
  const jailed = waitFor(second.socket, u => u.type === "match" &&
    u.play?.caught[0] === id && u.match.score[0] === 2);
  first.socket.send('[0.2,0.9,"start"]');
  first.socket.send('[0.3,1,"end"]');
  await jailed;
  second.socket.send("[0.9,0.8]");
  const third = await join();
  assert.equal(third.update.type, "welcome");
  const captive = third.update.players.find(p => p.id === id)!;
  assert.equal(captive.x, .25);
  assert.ok(captive.jailed);
  assert.equal(third.update.match.score[0], 2);
  const fourth = await join();
  const freed = waitFor(second.socket, u => u.type === "match" &&
    u.play?.saved[0] === id && u.match.score[1] >= 1);
  fourth.socket.send('[0.2,0.9,"start"]');
  fourth.socket.send('[0.3,1,"end"]');
  await freed;
  const other = await join("other");
  assert.equal(other.update.type, "welcome");
  assert.equal(other.update.players.length, 1);

  const rest = await Promise.all(Array.from({ length: capacity - 3 }, () => join()));
  assert.equal(rest.filter(c => c.update.type === "full").length, 1);
  const left = waitFor(first.socket, u => u.type === "leave" && u.id === id);
  second.socket.close();
  await left;
  const replacement = await join();
  assert.equal(replacement.update.type, "welcome");
  assert.equal(replacement.update.players.length, capacity);
  assert.ok(!replacement.update.players.some(p => p.id === id));
});
