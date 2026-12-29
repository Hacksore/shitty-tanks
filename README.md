# Mouse Troll

Use Node 24 and pnpm 12. Run `pnpm install` and `pnpm dev`. The project-local
`cf` CLI starts Vite and the Workers runtime together. No account is needed locally.

Open the printed URL in two tabs. Each tab gets a cursor in the default
`main` room. Share a URL like `/?room=party` for a separate room. Names are
case-insensitive and accept 1–32 letters (a–z), digits, hyphens or underscores.
Anyone with the room name can join. Full rooms retry automatically.

Try `?cursor=win`,
`?cursor=mac` or `?size=2`. The default size is 2.5×. Size overrides affect only your view.

## Box Out

Each connection gets a random name unique within the room. Your name appears
in the header and other players see it above your cursor.

Every round is **3v3**. Open a room alone to play alongside two bots against
three bots. New arrivals replace bots, and bots take over disconnected players.
The top scoreboard shows survivors. The team buttons show human seats taken.

Steer with WASD or Vim keys (H left, J down, K up, L right). Release to stop normal movement.
Crash tip-first into a rival to eliminate them for the round. After a hit,
your attack takes 1.25 seconds to recharge. Eliminate the entire opposing
team to win. At 90 seconds the team with more survivors wins, or the round
ends in a draw. All six cursors return after a six-second intermission.

Tap Shift or Space while moving to boost at 2.75× speed for 200 ms. The bar refills
in five seconds. Run over a lightning bolt to refill instantly. Each bolt is shared
by the room and returns after eight seconds. Full bars leave pickups available.

Boost locks your direction for the burst. When both tips connect in the same
tick, the faster approach wins. Aim straight at your opponent to maximize
closing speed. Within 8% of each other, both players bounce and lose their
attack for 350 ms. A clean side hit still beats a charge that misses.

Tap Q or E to sidestep left or right relative to your movement (or your last
heading when stopped). You move 104 units sideways and can neither hit nor be
hit for 180 ms. Dodge recharges in 2.5 seconds. You cannot dodge during a
boost or boost during a dodge.

Press M or use the Sound button to toggle 8-bit effects. Sound starts after
your first key press or click. Your browser remembers the setting.

The bottom hotbar shows ram, boost and dodge availability. Striped walls divide
the three lanes. Move diagonally into a wall to slide along it. Boosts and
sidesteps cannot cross walls, so leave room to dodge before committing.

The server moves cursors at 120 arena units per second at 20 Hz. It checks the
swept tip against each body in a shared 1280 × 800 arena. Display zoom and
cursor size settings do not change the collision bounds.

Invite copies the room link. Choose Volt, Ember, or Spectate with the room
controls, or use `?role=volt`, `?role=ember` or `?role=spectate`. Automatic
placement prefers a living bot on the team with fewer humans. If only eliminated
bots remain, you take a seat for the next round. When all six seats have humans,
new arrivals spectate and can choose a team when a spot opens. Up to 100 people
can connect to each room, including spectators.

## Development

- `pnpm check` generates Cloudflare types and checks browser, tests and Worker.
- `pnpm test` runs a WebSocket integration test on a separate local Vite server.
- `pnpm build` produces the client and Worker in `.cloudflare/output`.
- `pnpm exec cf auth login` signs in. Run `pnpm run deploy` to build and publish.

The Worker routes each room to a named Room Durable Object. Each WebSocket
attachment holds the player's ID, arrow style and normalized coordinates so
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
