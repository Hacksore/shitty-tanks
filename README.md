# Mouse Troll

Use Node 24 and pnpm 12. Run `pnpm install` and `pnpm dev`. The project-local
`cf` CLI starts Vite and the Workers runtime together. No account is needed locally.

Open the printed URL in two tabs. Each tab gets a tank in the default
`main` room. Share a URL like `/?room=party` for a separate room. Names are
case-insensitive and accept 1–32 letters (a–z), digits, hyphens or underscores.
Anyone with the room name can join. Full rooms retry automatically.

## Tank Battle

Each connection gets a random name unique within the room. Your name appears
in the header and other players see it above your tank. Click your name
to edit it. Names must be unique in the room and can contain up to 20 letters,
numbers, spaces, hyphens or underscores. The browser remembers your choice.

Every round is **5v5**. Open a room alone to play alongside four bots against
five bots. New arrivals replace bots, and bots take over disconnected players.
The top scoreboard shows survivors. Click Scoreboard or press **B** to
toggle the live frag rankings. The player who lands the killing shot earns
one frag. Frags stay with players across swaps and reset each round.
The team buttons show human seats taken.

Steer with WASD, the arrow keys or Vim keys (H left, J down, K up, L right). Release to stop normal movement.
Aim with the mouse and fire with **left click, Space or X**. Each tank holds three missiles.
Shots are spaced 600 ms apart. An empty magazine reloads automatically
in two seconds. Press **R** to reload early. The fire panel shows remaining
shots and the reload countdown. Everyone can see a countdown beside a
reloading tank’s name. Holding fire resumes shooting after reload.

Each tank starts with 3 HP. Missiles deal 1 damage, pass through
allies and stop at walls. Destroy all enemy tanks to win. At 90 seconds the
team with more survivors wins, with a draw on equal counts. Tanks respawn
at full health after a six-second intermission. The results table shows each
player’s frags, damage dealt, shots fired, hits and accuracy. Shield impacts
count as hits but deal no damage.

Two red health packs appear at random locations each round. Drive over one
to recover 1 HP. Full-health tanks leave it for someone else. Each collected
pack reappears at a random open spot after 8–14 seconds.

Two cyan shield pickups also spawn in random open spots and return after
8–14 seconds. Drive over one to block the next missile. A glowing ring marks
protected tanks. Shields do not stack and reset each round.

Tap Shift while moving to boost at 2.75× speed for 200 ms in a straight line.
Boost recharges in five seconds. Collect a lightning bolt to refill instantly.
Each bolt returns after eight seconds.

Tap Q or E to jump 104 units in your movement direction, or along your last
heading when stopped. For 180 ms you cannot shoot or be hit. Jump recharges
in 2.5 seconds. Boost and jump cannot overlap.

The top-right feed shows missile hits, including shield breaks. When you take
a hit, the center alert shows the attacker. Browsers with speech synthesis
announce the name of the tank you hit.

Press M or use the Sound button to toggle effects and voice callouts. Sound starts after
your first key press or click. Your browser remembers the setting.

The bottom hotbar shows missile, boost and jump availability. Rounds rotate
through Foundry, Glacier Pass, Sun Temple and Neon Circuit. The server generates
new mirrored cover each round. Wooden crates crack and break after three hits,
reinforced blocks take five, and stone blocks are permanent. All players see
the same damage and can drive or fire through destroyed cover. Your faint dashed aim guide ends at cover or the map edge.
Your tank and username appear pink-purple on Volt and orange on Ember.
Damaging shots push tanks back slightly. Only your own tank’s destruction
shakes your view. Reduced motion disables shake and flying debris.

Move diagonally into a wall to slide along it. Boosts and
jumps cannot cross walls, so leave room to jump before committing.

The server moves tanks at 120 arena units per second at 20 Hz. It checks
missiles against moving tanks and cover in a shared 1280 × 800 arena.

Invite copies the room link. Choose Volt, Ember, or Spectate with the room
controls, or use `?role=volt`, `?role=ember` or `?role=spectate`. Automatic
placement prefers a living bot on the team with fewer humans. If only eliminated
bots remain, you take a seat for the next round. If the other team is full, a living player
can switch by trading tanks with the living opponent closest to their lane.
Both tanks keep their positions, HP and cooldowns. Eliminated players wait
until the next round. When all ten seats have humans,
new arrivals spectate and can choose a team when a spot opens. Up to 100 people
can connect to each room, including spectators.

## Local Codex queue

Set `TANKS_CODEX_THREAD` in the ignored `.env.local` to the intended session UUID
and start `pnpm dev` with the Codex CLI available. Open the game on localhost
or 127.0.0.1. The queue is disabled in shared and production builds.

Type a draft in the bottom right and press Enter to add it to the review queue.
Review the oldest draft, then click **Approve & send** to submit just that draft
through `codex queue`, or **Reject** to discard it. The browser cannot choose
the destination thread. Each subsequent draft needs separate approval. The
local server keeps pending drafts in memory until restart. Anyone with access
to this computer’s local game can review drafts. If delivery is unconfirmed,
check the thread before retrying to avoid sending a duplicate.

## Development

- `pnpm check` generates Cloudflare types and checks browser, tests and Worker.
- `pnpm test` runs a WebSocket integration test on a separate local Vite server.
- `pnpm build` produces the client and Worker in `.cloudflare/output`.
- `pnpm exec cf auth login` signs in. Run `pnpm run deploy` to build and publish.

The Worker routes each room to a named Room Durable Object. Each WebSocket
attachment holds the player's ID, health and normalized coordinates so
idle rooms can hibernate. Positions are transient. The client sends key changes and the room batches moves before broadcasting. The client animates
locally at display speed. Shared limits and message types live in `src/protocol.ts`.

## Share local development

Stop `pnpm dev` and run `pnpm share` on the machine with cloudflared and the
pigg-dev tunnel credentials in `~/.cloudflared`. Open http://127.0.0.1:5174/
locally or share https://dev.pi.gg/?room=party. Both use the same local
Durable Objects, separate from production at https://pi.gg/.

The link is public while sharing. Visitors can see the browser source and live
updates. Press Ctrl+C to stop sharing. Use `pnpm dev` for local-only work.
The DNS record stays in place between sessions. Keep credentials outside Git.
When adding browser modules or assets, update the allowed paths in
`tunnel.yml` and restart sharing. Check the rules with
`cloudflared tunnel --config tunnel.yml ingress validate`.
