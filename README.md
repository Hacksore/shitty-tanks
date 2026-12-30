# Mouse Troll

Use Node 24 and pnpm 12. Run `pnpm install` and `pnpm dev`. The project-local
`cf` CLI starts Vite and the Workers runtime together. No account is needed locally.

Open the printed URL in two tabs. Each tab gets a tank in the default
`main` room. Share a URL like `/?room=party` for a separate room. Names are
case-insensitive and accept 1–32 letters (a–z), digits, hyphens or underscores.
Anyone with the room name can join. Full rooms retry automatically.

## Local game master

Open the local development URL and click **Admin** next to Scoreboard. When
running `pnpm share`, use `http://127.0.0.1:5174/?room=party` yourself and
give players the tunnel URL with the same room name. Spectators can host too.

- Switch **Fill empty seats** to **Bots off** for humans-only play. Changing this
  setting resets the round on the current map. Empty seats stay open for new
  players, and you can practice alone. **Bots on** restores automatic 5v5 fill.
- Set Volt and Ember bots independently to **Move and fire**, **Move only**
  or **Frozen**. Bot settings carry over between rounds while the room is occupied.
- Choose a map and click **Reset round** to regenerate cover, respawn everyone
  and clear the round stats without disconnecting anyone.

Admin access is based on local access to the dev server. Anyone using a browser
on the host machine can control the room. The dev server requires a direct loopback
connection, matching local Origin and Host, and no forwarding headers. The Worker
requires a server-generated credential that is absent in production. Admin commands
are separate from the player WebSocket.

## Tank Battle

Each connection gets a random name unique within the room. Your name appears
in the header and other players see it above your tank. Click your name
to edit it. Names must be unique in the room and can contain up to 20 letters,
numbers, spaces, hyphens or underscores. The browser remembers your choice.

By default, every round is **5v5**. Open a room alone to play alongside four bots against
five bots. New arrivals replace bots, and bots take over disconnected players.
Bots use A* to navigate around cover and recalculate routes as targets move
or destructible walls break. They push toward the enemy Nexus and engage
visible opponents along the way. They target exposed parts of the crystal
and rotate flanking runs between lanes after the 30-second mark.

The camera follows your tank at 2.45× zoom. The minimap shows your view
as a rectangle, your tank in white, teammates in blue and visible enemies
in red. After elimination the camera returns to the overview.

**Fog of war** gives each living tank 520 units of sight, shared across its
team. Cover blocks vision until destroyed or opened. Unseen terrain stays dim,
while enemy tanks, incoming missiles and pickups disappear outside vision.
You keep team vision after elimination. Spectators and the round-end screen
show the whole arena.

The top scoreboard shows remaining Nexus HP. Click Scoreboard or press **B** to
toggle the live frag rankings. The player who lands the killing shot earns
one frag. Frags stay with players across swaps and reset each round.
The team buttons show human seats taken.

Steer with WASD, the arrow keys or Vim keys (H left, J down, K up, L right). Release to stop normal movement.
Aim with the mouse and fire with **left click, Space or X**. Each tank holds three missiles.
Shots are spaced 600 ms apart. An empty magazine reloads automatically
in 1.8 seconds. Press **R** to reload early. The bottom HUD shows your health,
ammo, reload countdown, boost cooldown, shield and pickup hints. Holding fire resumes shooting after reload.

Each team starts behind five indestructible barriers in its own base. Drive
up or down to reach a gap, then push the north or south lane. The rocket
plaza connects both lanes between the cooling plants. The diamonds on the
minimap mark each base’s Nexus.

Living tanks block allies and enemies alike. You can slide around another tank,
but boosting and missile knockback cannot carry you through it. Eliminated tanks
and spectators leave the path clear.

Each tank starts with 3 HP. Missiles deal 1 damage, pass through
allies and stop at walls. Tanks respawn at a free base pad after five seconds,
including after a team wipe.

**Destroy the enemy Nexus to win.** Each crystal has 6 HP. Each direct enemy
hit removes 1 HP, including heavy rockets. Friendly fire and splash leave it
intact. The clock shows elapsed time. Rounds have no time limit and end only
when a Nexus falls. If both fall on the same tick, the round is a draw. Both bases reset after a six-second intermission. The results table shows each
player’s frags, damage dealt, shots fired, hits and accuracy. Shield impacts
count as hits but deal no damage.

Power-ups sit on raised platforms. A lit rim means your tank can use that
power-up. Hover over a platform or drive close to see its effect or why you
can't collect it. A full tank leaves the pickup available for someone else.

Two red health packs appear at random locations each round. Drive over one
to recover 1 HP. Full-health tanks leave it for someone else. Each collected
pack reappears at a random open spot after 8–14 seconds.

Two cyan shield pickups also spawn in random open spots and return after
8–14 seconds. Drive over one to block the next missile. A cyan outline around the
health bar marks protected tanks. Shields do not stack and reset each round.

Tap Shift while moving to boost at 2.75× speed for 200 ms in a straight line.
Boost recharges in five seconds. Collect a lightning bolt to refill instantly.
Each bolt returns after eight seconds.

The gold pad at the center equips one **Heavy Rocket** and recharges in 20
seconds. A gold launcher and HUD indicator mark your next shot. It uses one
round from your magazine and stays loaded through a reload. Direct hits and
blasts within 36 units deal 3 damage, falling to 2 within 52 and 1 within 72
(less than two tank widths). The blast only affects enemies. Shields absorb
the hit, cover stops splash, and purple reflectors still bank the rocket.
Heavy rounds do not stack and are lost on elimination or round reset.

The top-right feed only shows eliminations involving a human. Your own death
triggers a glowing center alert and screen shake (unless reduced motion is on).
Only you hear your double and triple kills, with up to six seconds between
kills. A finishing blow against the last opponent takes priority as a team kill.

Press M or use the Sound button to toggle sound effects. Sound starts after
your first key press or click. Your browser remembers the setting.

The harbor deck has twice the original floor area before cover, with cutaway
corners and two recessed bays. The striped blast gates open in pairs, north
after 30 seconds and south after 60. Land four hits on either gate to open
its lane early. Rain picks up as lanes open.

Rounds rotate through Foundry, Glacier Pass, Sun Temple and Neon Circuit. The server generates
new mirrored cover each round. Wooden crates crack and break after three hits,
reinforced blocks take five, and stone blocks are permanent. All players see
the same damage and can drive or fire through destroyed cover.
Your tank and username appear pink-purple on Volt and orange on Ember.
Damaging shots push tanks back slightly. Only your own tank’s destruction
shakes your view. Reduced motion disables shake and flying debris.

Move diagonally into a wall to slide along it. Boosts stop at walls.
Purple reflector blocks bounce missiles off the face they hit. Hover over a block
for a hint. Purple dashes preview the first bounce when aiming. Bank shots keep
their speed and shooter credit. After six bounces the next impact absorbs the shot.

The server moves tanks at 132 arena units per second at 20 Hz. It checks
missiles against moving tanks and cover in a shared 1920 × 1280 arena.

Invite copies the room link. Choose Volt, Ember, or Spectate with the room
controls, or use `?role=volt`, `?role=ember` or `?role=spectate`. Automatic
placement prefers a living bot on the team with fewer humans. If only eliminated
bots remain, you inherit the respawn timer. If the other team is full, a living player
can switch by trading tanks with the living opponent closest to their lane.
Both tanks keep their positions, HP and cooldowns. Eliminated players can change teams after respawning. When all ten seats have humans,
new arrivals spectate and can choose a team when a spot opens. Up to 100 people
can connect to each room, including spectators.

## Prompt submissions and host approval

Anyone in the game can submit a suggestion using the bottom-right input.
Type a dash and a space at the start of a line to see a bullet. Enter continues
the list, Tab indents and Shift+Tab outdents. Shift+Enter inserts a plain newline.
Remote players’ unfinished drafts are saved in local storage per room until
cleared or successfully submitted. Click
Submit or press Ctrl+Enter / ⌘+Enter to send it for review. Open **Prompt log** to
check whether a suggestion is pending, approved or rejected. Approval means Codex accepted the queued
prompt for processing.

**Prompt log** is available to everyone and shows new submissions across
rooms, including full text, submission time, decision and decision time.
Use Refresh for updates or Load older for earlier entries. The server keeps
pending prompts and the latest 1,000 decision receipts with their public text.
Never submit secrets. Older private drafts remain outside the public log.
Reload older game tabs before submitting to see the public notice.

Drafts from all rooms share one inbox per environment. It holds up to
50 drafts of 4,000 characters each. Submitting a draft never sends it to Codex.

During `pnpm share`, give players https://dev.pi.gg/ and open
http://127.0.0.1:5174/ on the host computer to review drafts. The local game
checks for new submissions every 2.5 seconds. Open **Prompt log** and select
**Review** on any pending entry. Read the entire prompt in fullscreen.
Escape or **Back to log** leaves it pending. If the selected draft changes,
the review closes. **Queue for Codex** sends the displayed draft to the
configured Codex thread. **Reject** marks it rejected without sending it.
To remove a pending suggestion entirely, open **Admin → Manage prompt queue**
or **Prompt log** on localhost. Choose **Delete**, check the displayed text, then
choose **Delete permanently**. This removes it from the inbox and public log
without sending it to Codex. Approved and rejected entries keep their history.

Each draft requires a separate decision. If delivery is unconfirmed, check
the thread before retrying. Treat suggestions as untrusted input.

The public game has no approval controls. The review bridge requires a
loopback connection to the host, the host's local origin, and a server-side
review key. Keep `TANKS_REVIEW_KEY` and `TANKS_CODEX_THREAD` in the host's
ignored `.env.local`. Only the key fingerprint belongs in
`src/worker/reviewer.ts`. Anyone using the host's local browser can review
drafts. Do not share the key or forward the local review endpoint.

The shared development game and a deployed Worker have separate SQLite
inboxes. To review a deployed pi.gg inbox after deployment, set
`TANKS_INBOX=production` in the host's `.env.local` and restart the local
server. Unset it to return to the development inbox.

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
