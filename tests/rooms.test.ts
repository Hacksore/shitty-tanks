import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";
import { arenaWidth, nexus, capacity, type Update } from "../src/protocol.ts";

test("5v5 team swaps, bot replacement, Nexus victory, rematch, spectators and room capacity", { timeout: 60000 }, async t => {
  const server = await createServer({ server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
  await server.listen();
  const sockets: WebSocket[] = [];
  t.after(async () => {
    for (const socket of sockets) socket.close();
    await server.close();
  });
  // Test servers use ephemeral storage, separate from real pending drafts.
  const origin = new URL(server.resolvedUrls!.local[0]).origin;
  function post(path: string, body: object, headers = {}) {
    return fetch(origin + path, {method: "POST", headers: {
      "content-type": "application/json", origin, "x-tank-prompt": "1", ...headers,
    }, body: JSON.stringify(body)});
  }
  assert.equal((await post("/prompts", {action: "add", publish: true, text: "draft"}, {origin: "https://example.org"})).status, 403);
  assert.equal((await post("/prompts", {action: "add", publish: true, text: "hidden\u202eorder"})).status, 400);
  assert.equal((await post("/prompts", {action: "add", text: "private draft"})).status, 400);
  const added = await post("/prompts", {action: "add", publish: true, text: "Sample draft"});
  assert.equal(added.status, 201);
  const receipt = await added.json();
  assert.deepEqual(Object.keys(receipt), ["id"]);
  const log = await (await post("/prompts", {action: "log"})).json();
  assert.deepEqual(log.entries, [{number: 1, text: "Sample draft", submittedAt: log.entries[0].submittedAt,
    decidedAt: null, status: "pending"}]);
  assert.ok(log.entries[0].submittedAt > 0);
  assert.equal(log.more, false);
  assert.deepEqual((await (await post("/prompts", {action: "log", before: 1})).json()).entries, []);
  assert.equal((await post("/prompts", {action: "log", before: -1})).status, 400);
  const lookup = await post("/prompts", {action: "status", ids: [receipt.id, crypto.randomUUID()]});
  assert.deepEqual(await lookup.json(), { [receipt.id]: "pending" });
  for (const action of ["list", "approve", "reject", "delete", "remove"]) {
    assert.equal((await post("/prompts", {action})).status, 403);
  }
  assert.equal((await post("/__local-prompts", {action: "list"}, {"cf-connecting-ip":"192.0.2.1"})).status, 403);
  assert.equal((await post("/prompts", {action: "remove", decision: "deleted", id: receipt.id})).status, 403);
  assert.equal((await post("/__local-prompts", {action: "delete", id: receipt.id}, {"x-forwarded-for":"192.0.2.1"})).status, 403);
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
  assert.equal(initial.players.length, 10);
  assert.equal(initial.players.filter(p => p.bot).length, 9);
  assert.deepEqual(initial.match.alive, [5, 5]);
  const second = await join();
  assert.equal(second.update.type, "welcome");
  assert.deepEqual(second.update.match.map, initial.match.map);
  assert.equal(initial.packs.filter(p => p.kind === "medkit").length, 2);
  assert.equal(initial.packs.filter(p => p.kind === "shield").length, 2);
  assert.deepEqual(second.update.packs, initial.packs);
  const id = second.update.id;
  const rival = second.update.players.find(p => p.id === id)!;
  assert.equal(second.update.players.length, 10);
  assert.equal(second.update.players.filter(p => p.bot).length, 8);
  assert.ok(initial.players.filter(p => p.team === rival.team).every(p => p.concealed && !p.x && !p.y));
  assert.ok(!rival.concealed);
  const others = await Promise.all(Array.from({ length: 8 }, () => join()));
  const viewer = await join();
  assert.equal(viewer.update.type, "welcome");
  assert.equal(viewer.update.players.filter(p => !p.spectating).length, 10);
  assert.ok(viewer.update.players.every(p => !p.bot));
  const viewerId = viewer.update.id;
  assert.ok(viewer.update.players.find(p => p.id === viewerId)!.spectating);
  const renamed = waitFor(first.socket, u => u.type === "move" &&
    u.players.some(p => p.id === viewerId && p.name === "Tank Ace"));
  viewer.socket.send("name:  Tank   Ace ");
  await renamed;
  for (const name of ["tank ace", "<bad>", "  ", "a".repeat(21)]) {
    const rejected = waitFor(first.socket, u => u.type === "nameError");
    first.socket.send("name:" + name);
    await rejected;
  }
  const denied = waitFor(viewer.socket, u => u.type === "denied");
  viewer.socket.send("volt");
  await denied;

  assert.equal(new Set(viewer.update.players.filter(p => !p.spectating).map(p => p.x + "," + p.y)).size, 10);
  const original = initial.players.find(p => p.id === initial.id)!;
  for (const team of [1, 0] as const) {
    const swapped = waitFor(viewer.socket, u => u.type === "match" &&
      u.players.some(p => p.id === initial.id && p.team === team && p.x === (team ? rival : original).x) &&
      u.players.some(p => p.id === id && p.team !== team && p.x === (team ? original : rival).x) &&
      u.match.alive.every(n => n === 5) && [0, 1].every(side =>
        u.players.filter(p => p.team === side && !p.spectating && !p.bot).length === 5));
    first.socket.send(team ? "ember" : "volt");
    await swapped;
  }

  // Take the north bypass, turn into the enemy base and fire two magazines.
  const attacker = [first, ...others].find(({ update }) => update.type === "welcome" &&
    update.players.some(p => p.id === update.id && p.team === 0 && p.y === .25))!;
  assert.equal(attacker.update.type, "welcome");
  const attackerId = attacker.update.id;
  for (let i = 0; i < 14; i++) {
    const step = waitFor(attacker.socket, u => u.type === "move" && u.players.some(p => p.id === attackerId));
    attacker.socket.send("1");
    attacker.socket.send("0");
    await step;
  }
  const inBase = waitFor(attacker.socket, u => u.type === "move" &&
    u.players.some(p => p.id === attackerId && p.x * arenaWidth >= 1480));
  attacker.socket.send("8");
  const steering = setInterval(() => attacker.socket.send("8"), 400);
  t.after(() => clearInterval(steering));
  await inBase;
  clearInterval(steering);
  attacker.socket.send("0");
  const win = waitFor(viewer.socket, u => u.type === "match" && u.match.phase === "over" &&
    nexus(u.match.map, 1)?.hp === 0 && nexus(u.match.map, 0)?.hp === 6 &&
    u.match.results?.length === 10 && u.match.stats[attackerId]?.damage === 6 &&
    u.match.alive.every(n => n === 5));
  const shooting = setInterval(() => attacker.socket.send("fire:1.30"), 150);
  t.after(() => clearInterval(shooting));
  await win;
  clearInterval(shooting);

  const replaced = waitFor(viewer.socket, u => u.type === "match" &&
    u.players.some(p => p.bot && !p.dead && p.team === 1) && !u.players.some(p => p.id === id));
  second.socket.close();
  await replaced;
  const filled = waitFor(viewer.socket, u => u.type === "match" &&
    u.players.some(p => p.id === viewerId && !p.dead && !p.spectating));
  viewer.socket.send("ember");
  await filled;
  const restarted = waitFor(first.socket, u => u.type === "match" && u.match.phase === "live" &&
    u.match.map.index !== initial.match.map.index && nexus(u.match.map, 1)?.hp === 6 && u.match.alive.every(n => n === 5) && !Object.keys(u.match.frags).length &&
    u.players.every(p => !p.dead && (p.concealed || (p.hp === 3 && p.ammo === 3))));
  await restarted;

  const boost = waitFor(first.socket, u => u.type === "move" &&
    u.players.some(p => p.id === initial.id && (p.burstUntil ?? 0) > u.now));
  first.socket.send("!1");
  await boost;
  first.socket.send("0");

  const other = await join("other&role=spectate");
  assert.equal(other.update.type, "welcome");
  assert.equal(other.update.players.filter(p => p.bot).length, 10);
  const botMove = waitFor(other.socket, u => u.type === "move" && u.players.some(p => p.bot && p.heading !== undefined));
  await botMove;
  const rest = await Promise.all(Array.from({ length: capacity - 9 }, () => join()));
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
