import { boosting, pickups, rechargeTime, goal, teams, type Match, type Player, type Point, type Team } from "../protocol";
import { createCursor } from "./cursor";

export const get = (id: string) => document.getElementById(id)!;
export function write(node: HTMLElement, text: string) {
  if (node.textContent !== text) node.textContent = text;
}
export function log(text: string, team?: Team) {
  const line = document.createElement("div");
  if (team !== undefined) line.dataset.team = String(team);
  line.textContent = text;
  const feed = get("feed");
  feed.append(line);
  if (feed.childElementCount > 6) feed.firstElementChild!.remove();
}

function layer(name: string) {
  const node = document.createElement("div");
  node.className = name;
  document.body.append(node);
  return node;
}

const bolts = pickups.map(({ x, y }) => {
  const bolt = layer("bolt game");
  bolt.style.left = x * 100 + "%";
  bolt.style.top = y * 100 + "%";
  bolt.setAttribute("aria-hidden", "true");
  return bolt;
});

export function paintBoost(me: Player, returns: number[], now: number, over: boolean) {
  bolts.forEach((bolt, i) => {
    bolt.hidden = over || returns[i] > now;
  });
  if (me.spectating) return;
  const remaining = Math.max(0, (me.refillAt ?? 0) - now);
  const percent = Math.max(0, 1 - remaining / rechargeTime);
  get("charge").style.transform = `scaleX(${percent})`;
  write(get("boostState"), boosting(me, now) ? "BOOST!" :
    remaining ? Math.floor(percent * 100) + "%" : "READY");
}

export function explode(p: Point, team: Team) {
  const burst = layer("burst");
  burst.dataset.team = String(team);
  burst.style.left = p.x * 100 + "%";
  burst.style.top = p.y * 100 + "%";
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (let i = 0; i < 22; i++) {
      const spark = document.createElement("i");
      spark.style.setProperty("--angle", (i * 360 / 22) + "deg");
      spark.style.setProperty("--range", 48 + Math.random() * 94 + "px");
      burst.append(spark);
    }
  }
  window.setTimeout(() => burst.remove(), 800);
}

export function avatar(player: Player, size: number, local = false) {
  const tag = layer("tag");
  tag.style.setProperty("--gap", Math.max(16, 13 * size + 3) + "px");
  const cursor = createCursor(player.windows, size, local, tag);
  if (local) tag.classList.add("self");
  let lastTeam: Team | undefined;
  return {
    player, cursor,
    move: cursor.move,
    paint(now: number) {
      const p = this.player;
      if (p.spectating) return;
      if (p.team !== lastTeam) {
        lastTeam = p.team;
        tag.dataset.team = String(p.team);
        cursor.team(p.team);
      }
      tag.classList.toggle("boosting", boosting(p, now));
      const shield = (p.shield ?? 0) > now;
      tag.classList.toggle("shield", shield);
      const label = local ? "YOU" : p.name;
      if (tag.dataset.label !== label) tag.dataset.label = label;
    },
    remove() {
      tag.remove();
      cursor.remove();
    }
  };
}

export function scoreboard(match: Match, me: Player, now: number, ready: number, active: number) {
  const { phase, score, ends } = match;
  const secs = Math.max(0, Math.ceil((ends - now) / 1000));
  const solo = phase === "practice";
  const waiting = solo && active !== 1;
  const over = phase === "over";
  const winner = score[0] === score[1] ? "Draw" : teams[score[0] > score[1] ? 0 : 1] + " wins";
  write(get("clock"), waiting ? "WAIT" : solo ? "SOLO" : Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0"));
  write(get("mode"), waiting ? "Lobby" : solo ? "Practice" : over ? "Rematch" : "First to " + goal);
  write(get("volt"), String(score[0]));
  write(get("ember"), String(score[1]));
  write(get("identity"), me.spectating ? "Spectating" : teams[me.team] + " / " + me.name);
  const team = me.spectating ? "watch" : String(me.team);
  if (get("identity").dataset.team !== team) get("identity").dataset.team = team;
  write(get("banner"), over ? winner + " · New round in " + secs : "");
  write(get("hint"), me.spectating ? "Spectating" : waiting ? "Waiting for an opponent" : over ? "Round complete" :
    ready > now ? "Reloading · " + ((ready - now) / 1000).toFixed(1) + "s" :
    (me.shield ?? 0) > now ? "Shield active" : solo ? "WASD / HJKL · Ram the bot tip-first" : "WASD / HJKL · Ram rivals tip-first");
  write(get("rules"), me.spectating ? "Choose a team to play" : solo ? "Invite a rival to start a match" : "+2 per hit · Instant respawns");
}
