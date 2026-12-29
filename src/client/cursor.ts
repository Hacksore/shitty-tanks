import { arenaWidth, boosting, tick, type Player, type Point } from "../protocol.ts";

type Pose = Point & { angle: number };
type Sample = Pose & { at: number };

// A small playout buffer absorbs packet jitter without extrapolating past a hit.
export function motion() {
  const queue: Sample[] = [];
  let stamp = 0;
  function sample(now: number): Pose {
    while (queue.length > 1 && queue[1].at <= now) queue.shift();
    const [a, b] = queue;
    if (!b || now <= a.at) return a;
    const t = (now - a.at) / (b.at - a.at);
    const turn = b.angle - a.angle;
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      angle: a.angle + Math.atan2(Math.sin(turn), Math.cos(turn)) * t,
    };
  }
  return {
    sample,
    clear() { queue.length = 0; },
    pending() { return queue.length > 1; },
    push(pose: Pose, now: number, serverTime: number, buffered: boolean, snap: boolean) {
      const last = queue.at(-1);
      if (!snap && last && last.x === pose.x && last.y === pose.y && last.angle === pose.angle) return;
      const elapsed = serverTime - stamp;
      stamp = serverTime;
      if (snap || !last) {
        queue.length = 0;
        queue.push({ ...pose, at: now });
        return;
      }
      if (!buffered || elapsed <= 0 || elapsed > 3 * tick || now >= last.at + tick * .5) {
        // Local input stays responsive. Resume from the visible pose after a stall.
        const current = sample(now);
        queue.length = 0;
        const start = buffered ? now + tick * .4 : now;
        queue.push({ ...current, at: start }, { ...pose, at: start + tick });
        return;
      }
      sample(now);
      // Retain server spacing through early/late arrivals, bounding accumulated lag.
      const at = Math.min(now + 2 * tick, Math.max(now + tick * .5, last.at + elapsed));
      if (at <= last.at) {
        Object.assign(last, pose);
      } else {
        queue.push({ ...pose, at });
      }
    },
  };
}

export function createTank(local: boolean, tag: HTMLElement) {
  const template = document.querySelector("template")!;
  const cursor = template.content.querySelector("svg")!.cloneNode(true) as SVGSVGElement;
  const field = document.getElementById("field")!;
  const hull = cursor.querySelector<SVGGElement>(".hull")!;
  const turret = cursor.querySelector<SVGGElement>(".turret")!;
  const size = () => field.clientWidth / arenaWidth;
  cursor.classList.toggle("local", local);
  field.append(cursor);

  const path = motion();
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const trail = new Set<SVGSVGElement>();
  let trailUntil = 0;
  let lastEcho: Point | undefined;
  function clearTrail() {
    trailUntil = 0;
    lastEcho = undefined;
    for (const echo of trail) echo.remove();
    trail.clear();
  }

  // Sample the displayed path so afterimages follow interpolated turns and wall slides.
  function leaveEcho(x: number, y: number) {
    if (lastEcho && Math.hypot(x - lastEcho.x, y - lastEcho.y) < 10 * size()) return;
    lastEcho = { x, y };
    const echo = cursor.cloneNode(true) as SVGSVGElement;
    echo.classList.remove("local");
    echo.classList.add("boost-echo");
    trail.add(echo);
    field.append(echo);
    echo.animate([{ opacity: .48 }, { opacity: 0 }], { duration: 190, fill: "forwards" }).onfinish = () => {
      echo.remove();
      trail.delete(echo);
    };
  }
  const center = { x: 0, y: 0 };
  let frame = 0;
  function draw(now: number) {
    const { x, y, angle } = path.sample(now);
    center.x = x / field.clientWidth;
    center.y = y / field.clientHeight;
    tag.style.transform = `translate3d(${x}px,${y}px,0)`;
    tag.style.setProperty("--x", x + "px");
    tag.classList.toggle("below", y < 40 + size() * 24);
    cursor.style.transform = `translate3d(${x - 12}px,${y - 12}px,0) scale(${size()})`;
    hull.style.transform = `rotate(${angle}rad)`;
    if (now < trailUntil && !reducedMotion.matches) leaveEcho(x, y);
    frame = path.pending() ? requestAnimationFrame(draw) : 0;
  }

  return {
    center,
    move(p: Player, snap = false, serverTime = 0) {
      tag.hidden = !!p.spectating || !!p.dead;
      cursor.style.display = tag.hidden ? "none" : "";
      if (tag.hidden || snap) {
        cancelAnimationFrame(frame);
        frame = 0;
        path.clear();
        clearTrail();
      }
      if (tag.hidden) return;
      const angle = p.heading ?? 0;
      if (!local || snap) turret.style.transform = `rotate(${p.aim ?? angle}rad)`;
      const now = performance.now();
      if (serverTime && boosting(p, serverTime)) {
        if (now >= trailUntil) lastEcho = undefined;
        trailUntil = now + p.burstUntil! - serverTime;
      } else {
        trailUntil = 0;
      }
      path.push({ x: p.x * field.clientWidth, y: p.y * field.clientHeight, angle }, now, serverTime, !!p.bot, snap);
      if (!frame) draw(now);
    },
    aim(angle: number) {
      turret.style.transform = `rotate(${angle}rad)`;
    },
    team(index: number) {
      cursor.dataset.team = String(index);
    },
    remove() {
      cancelAnimationFrame(frame);
      clearTrail();
      cursor.remove();
    },
  };
}
