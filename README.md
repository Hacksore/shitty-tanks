# Mouse Troll

Use Node 24 and pnpm 12. Run `pnpm install` and `pnpm dev`. The project-local
`cf` CLI starts Vite and the Workers runtime together. No account is needed locally.

Open the printed URL in two tabs. Each tab gets a cursor in the default
`main` room. Share a URL like `/?room=party` for a separate room. Names are
case-insensitive and accept 1–32 letters (a–z), digits, hyphens or underscores.
Anyone with the room name can join. Full rooms retry automatically.

Hold Shift to compare the arrow with your system cursor. Try `?cursor=win`,
`?cursor=mac` or `?size=2`. The size setting affects your own view.

## Box Out

Drag and release a rectangle around rival cursors to jail them for six seconds.
Each rival earns your team two points. Box a jailed teammate to rescue them
for one point. You can catch and rescue several cursors in one drag. A dashed
ring marks three seconds of protection after release. Striped boxes are too large.
Volt uses blue squares and solid outlines. Ember uses yellow triangles and dashed outlines.
Press Escape to cancel a drag. Valid throws take 1.25 seconds to recharge.

Play against the practice target while alone. Invite copies the room link.
The second player starts a fresh Volt vs Ember match. Teams balance automatically.
Reach 15 points or lead after 90 seconds to win. Ties stand, and the next round
starts after six seconds. Scores are temporary and reset when the room goes solo.

## Development

- `pnpm check` generates Cloudflare types and checks browser, tests and Worker.
- `pnpm test` runs a WebSocket integration test on a separate local Vite server.
- `pnpm build` produces the client and Worker in `.cloudflare/output`.
- `pnpm exec cf auth login` signs in. Run `pnpm run deploy` to build and publish.

The Worker routes each room to a named Room Durable Object. Each WebSocket
attachment holds the player's ID, arrow style and normalized coordinates so
idle rooms can hibernate. Positions are transient. The client samples changes
at 20 Hz and the room batches moves before broadcasting. The client animates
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
