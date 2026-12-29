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

Steer with WASD or Vim keys (H left, J down, K up, L right). Release to stop. Crash tip-first into a rival to score
two points. The rival immediately respawns in open space with three seconds of
protection, shown by a dashed ring. Successful impacts take 1.25 seconds to
recharge. Volt uses blue squares and Ember
uses yellow triangles.

Tap Shift or Space while moving to boost at 2.75× speed for 200 ms. The bar refills
in five seconds. Run over a lightning bolt to refill instantly. Each bolt is shared
by the room and returns after eight seconds. Full bars leave pickups available.

The server moves cursors at 240 arena units per second at 20 Hz. It checks the
swept tip against each body in a shared 1280 × 800 arena. Display zoom and
cursor size settings do not change the collision bounds.

Play against the practice target while alone. Invite copies the room link.
Choose Volt, Ember, or Spectate with the room controls. New players default to
the smaller team. Set `?role=spectate`, `?role=volt` or `?role=ember` to join in
that role. Spectators share the room capacity and cannot interact with gameplay.
A match starts when both teams have players.
Reach 16 points or lead after 90 seconds to win. Ties stand, and the next round
starts after six seconds. Scores are temporary and reset when either team empties.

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
