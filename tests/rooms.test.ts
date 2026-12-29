import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";
import { capacity, type Update } from "../src/protocol.ts";

test("3v3 bot replacement, elimination, rematch, spectators and room capacity", { timeout: 30000 }, async t => {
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
  const initial = first.update;
  assert.equal(initial.players.length, 6);
  assert.equal(initial.players.filter(p => p.bot).length, 5);
  assert.deepEqual(initial.match.alive, [3, 3]);
  const second = await join();
  assert.equal(second.update.type, "welcome");
  assert.equal(initial.packs.length, 2);
  assert.deepEqual(second.update.packs, initial.packs);
  const id = second.update.id;
  const rival = second.update.players.find(p => p.id === id)!;
  assert.equal(second.update.players.length, 6);
  assert.equal(second.update.players.filter(p => p.bot).length, 4);
  assert.ok(initial.players.some(p => p.bot && p.team === rival.team && p.x === rival.x && p.y === rival.y));
  const others = await Promise.all(Array.from({ length: 4 }, () => join()));
  const viewer = await join();
  assert.equal(viewer.update.type, "welcome");
  assert.equal(viewer.update.players.filter(p => !p.spectating).length, 6);
  assert.ok(viewer.update.players.every(p => !p.bot));
  const viewerId = viewer.update.id;
  assert.ok(viewer.update.players.find(p => p.id === viewerId)!.spectating);
  const denied = waitFor(viewer.socket, u => u.type === "denied");
  viewer.socket.send("volt");
  await denied;

  // All three Volt players fire down their lanes.
  const volt = [first, ...others].filter(({ update }) => {
    assert.equal(update.type, "welcome");
    const { id, players } = update;
    return players.some(p => p.id === id && p.team === 0);
  });
  assert.equal(volt.length, 3);
  const wipe = waitFor(viewer.socket, u => u.type === "match" && u.match.phase === "over" &&
    u.match.alive[1] === 0 && u.players.filter(p => p.dead).length === 3);
  function drive() {
    for (const c of volt) c.socket.send("fire:0");
  }
  drive();
  const steering = setInterval(drive, 250);
  t.after(() => clearInterval(steering));
  await wipe;
  clearInterval(steering);

  const replaced = waitFor(viewer.socket, u => u.type === "match" &&
    u.players.some(p => p.bot && p.dead && p.team === 1) && !u.players.some(p => p.id === id));
  second.socket.close();
  await replaced;
  const filled = waitFor(viewer.socket, u => u.type === "match" &&
    u.players.some(p => p.id === viewerId && p.dead && !p.spectating));
  viewer.socket.send("ember");
  await filled;
  const restarted = waitFor(first.socket, u => u.type === "match" && u.match.phase === "live" &&
    u.match.alive.every(n => n === 3) && u.players.every(p => !p.dead && p.hp === 3));
  await restarted;

  const sidestep = waitFor(first.socket, u => u.type === "move" &&
    u.players.some(p => p.id === initial.id && (p.dodgeReady ?? 0) > u.now && (p.dodgeUntil ?? 0) > u.now));
  first.socket.send("q0");
  await sidestep;

  const other = await join("other&role=spectate");
  assert.equal(other.update.type, "welcome");
  assert.equal(other.update.players.filter(p => p.bot).length, 6);
  const botMove = waitFor(other.socket, u => u.type === "move" && u.players.some(p => p.bot && p.heading !== undefined));
  await botMove;
  const rest = await Promise.all(Array.from({ length: capacity - 5 }, () => join()));
  assert.equal(rest.filter(c => c.update.type === "full").length, 1);
  const left = waitFor(first.socket, u => u.type === "leave" && u.id === viewerId);
  viewer.socket.close();
  await left;
  const replacement = await join();
  assert.equal(replacement.update.type, "welcome");
  assert.equal(replacement.update.players.length, capacity);
  const names = replacement.update.players.map(p => p.name);
  assert.equal(new Set(names).size, capacity);
  assert.ok(names.every(name => /^[A-Za-z]+ [A-Za-z]+$/.test(name)));
  assert.equal(replacement.update.players.find(p => p.id === initial.id)?.name, initial.players[0].name);
  assert.ok(!replacement.update.players.some(p => p.id === viewerId));
});
