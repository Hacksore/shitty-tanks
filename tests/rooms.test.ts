import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";
import { arenaHeight, arenaWidth, keys, capacity, type Update } from "../src/protocol.ts";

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
  const victim = second.update.players.find(p => p.id === id)!;
  const driver = first.update.id;
  function steer(x: number, y: number) {
    const dx = (victim.x - x) * arenaWidth;
    const dy = (victim.y - y) * arenaHeight;
    const horizontal = dx > 0 ? keys.KeyD : keys.KeyA;
    const vertical = dy > 0 ? keys.KeyS : keys.KeyW;
    const held = Math.abs(dx) >= Math.abs(dy) ? horizontal : vertical;
    first.socket.send(held.toString(16));
  }
  const respawned = waitFor(first.socket, u => {
    if (u.type === "move") {
      const p = u.players.find(p => p.id === driver);
      if (p) steer(p.x, p.y);
    }
    return u.type === "match" && u.plays?.[0].target === id && u.match.score[0] === 2;
  });
  first.socket.send("[4,-1]");
  steer(first.update.players[0].x, first.update.players[0].y);
  await respawned;
  first.socket.send("0");
  const third = await join();
  assert.equal(third.update.type, "welcome");
  const spawn = third.update.players.find(p => p.id === id)!;
  assert.notEqual(spawn.x, victim.x);
  assert.ok(spawn.shield);
  const moved = waitFor(second.socket, u => u.type === "move" &&
    u.players.some(p => p.id === id && p.y > spawn.y && p.shield === spawn.shield));
  second.socket.send(keys.KeyS.toString(16));
  await moved;
  second.socket.send("0");
  assert.equal(third.update.match.score[0], 2);
  const other = await join("other");
  assert.equal(other.update.type, "welcome");
  assert.equal(other.update.players.length, 1);

  const viewer = await join("other&role=spectate");
  assert.equal(viewer.update.type, "welcome");
  const viewerId = viewer.update.id;
  const seat = viewer.update.players.find(p => p.id === viewerId)!;
  assert.ok(seat.spectating);
  assert.equal(viewer.update.match.phase, "practice");
  viewer.socket.send("!8");
  const check = await join("other&role=spectate");
  assert.equal(check.update.type, "welcome");
  const spectator = check.update.players.find(p => p.id === viewerId)!;
  assert.equal(spectator.x, seat.x);
  assert.equal(spectator.refillAt, undefined);
  const switchRole = async (role: string, phase: string, team: number, watching = false) => {
    const changed = waitFor(check.socket, u => u.type === "match" && u.match.phase === phase &&
      u.players.some(p => p.id === viewerId && p.team === team && !!p.spectating === watching));
    viewer.socket.send(role);
    await changed;
  };
  await switchRole("volt", "practice", 0);
  await switchRole("ember", "live", 1);
  const observed = waitFor(check.socket, u => u.type === "move" &&
    u.players.some(p => p.id === viewerId && p.x > seat.x));
  viewer.socket.send("8");
  await observed;
  await switchRole("spectate", "practice", 1, true);

  const rest = await Promise.all(Array.from({ length: capacity - 2 }, () => join()));
  assert.equal(rest.filter(c => c.update.type === "full").length, 1);
  const left = waitFor(first.socket, u => u.type === "leave" && u.id === id);
  second.socket.close();
  await left;
  const replacement = await join();
  assert.equal(replacement.update.type, "welcome");
  assert.equal(replacement.update.players.length, capacity);
  const names = replacement.update.players.map(p => p.name);
  assert.equal(new Set(names).size, capacity);
  assert.ok(names.every(name => /^[A-Za-z]+ [A-Za-z]+$/.test(name)));
  assert.equal(replacement.update.players.find(p => p.id === driver)?.name, first.update.players[0].name);
  assert.ok(!replacement.update.players.some(p => p.id === id));
});
