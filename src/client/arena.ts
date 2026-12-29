import { box, goal, teams, type Match, type Player, type Point, type Team } from "../protocol";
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

export function avatar(player: Player, size: number, local = false) {
  const cursor = createCursor(player.windows, size, local);
  const tag = layer("tag");
  if (local) tag.classList.add("self");
  const rect = layer("rect");
  rect.hidden = true;
  let lastTeam: Team | undefined;
  return {
    player, cursor,
    move(pos: Point, snap = false) {
      const x = pos.x * innerWidth, y = pos.y * innerHeight;
      tag.style.transform = `translate3d(${x}px,${y}px,0)`;
      tag.classList.toggle("flip", x > innerWidth - 150);
      tag.classList.toggle("up", pos.y > .88);
      cursor.move(x, y, snap);
    },
    paint(now: number, pos: Point, origin?: Point) {
      const p = this.player;
      if (p.team !== lastTeam) {
        lastTeam = p.team;
        tag.dataset.team = rect.dataset.team = String(p.team);
        cursor.team(p.team);
      }
      const jailed = (p.jailed ?? 0) - now;
      const shield = jailed <= 0 && (p.shield ?? 0) > now;
      tag.classList.toggle("jailed", jailed > 0);
      tag.classList.toggle("shield", shield);
      const name = p.id === "bot" ? "BOT" : (local ? "YOU " : "") + "#" + p.id;
      const label = name + (jailed > 0 ? " · " + Math.ceil(jailed / 1000) + "s" : shield ? " ◇" : "");
      if (tag.dataset.label !== label) tag.dataset.label = label;
      if (rect.hidden === !!origin) rect.hidden = !origin;
      if (!origin) return;
      const b = box(origin, pos);
      rect.classList.toggle("invalid", !b.valid);
      rect.style.cssText = `left:${b.left * 100}%;top:${b.top * 100}%;width:${b.width * 100}%;height:${b.height * 100}%`;
    },
    remove() {
      tag.remove();
      rect.remove();
      cursor.remove();
    }
  };
}

export function scoreboard(match: Match, me: Player, now: number, ready: number, dragging: boolean) {
  const { phase, score, ends } = match;
  const secs = Math.max(0, Math.ceil((ends - now) / 1000));
  const solo = phase === "practice";
  const over = phase === "over";
  const jailed = Math.ceil(((me.jailed ?? 0) - now) / 1000);
  const winner = score[0] === score[1] ? "Draw" : teams[score[0] > score[1] ? 0 : 1] + " wins";
  write(get("clock"), solo ? "SOLO" : Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0"));
  write(get("mode"), solo ? "Practice" : over ? "Rematch" : "First to " + goal);
  write(get("volt"), String(score[0]));
  write(get("ember"), String(score[1]));
  write(get("identity"), teams[me.team] + "  /  #" + me.id);
  if (get("identity").dataset.team !== String(me.team)) get("identity").dataset.team = String(me.team);
  write(get("banner"), over ? winner + " · New round in " + secs : "");
  write(get("hint"), over ? "Round complete" : jailed > 0 ? "Jailed · " + jailed + "s" :
    dragging ? "Release to box" : ready > now ? "Reloading · " + ((ready - now) / 1000).toFixed(1) + "s" :
    (me.shield ?? 0) > now ? "Shield active" : solo ? "Drag a box around the bot" : "Drag a box around cursors");
  write(get("rules"), solo ? "Invite a rival to start a match" : "Jail rivals +2   /   Free teammates +1");
}
