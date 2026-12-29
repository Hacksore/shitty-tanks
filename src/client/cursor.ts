import { arenaHeight, arenaWidth, tick, type Player } from "../protocol";

export function createCursor(windows: boolean, size: number, local: boolean, tag: HTMLElement) {
  const template = document.querySelector("template")!;
  const cursor = template.content.querySelector("svg")!.cloneNode(true) as SVGSVGElement;
  cursor.querySelector(windows ? ".mac" : ".win")!.remove();
  cursor.classList.toggle("local", local);
  document.body.append(cursor);

  const tipAngle = windows ? Math.atan2(-10, -4) : Math.atan2(-8.2, -3);
  let x = 0, y = 0, frame = 0, placed = false;
  return {
    move(p: Player, snap = false) {
      cancelAnimationFrame(frame);
      tag.hidden = !!p.spectating;
      cursor.style.display = p.spectating ? "none" : "";
      if (p.spectating) {
        placed = false;
        return;
      }
      const start = performance.now(), x0 = x, y0 = y;
      const tx = p.x * innerWidth, ty = p.y * innerHeight;
      const angle = p.heading === undefined ? 0 : Math.atan2(
        Math.sin(p.heading) * innerHeight / arenaHeight,
        Math.cos(p.heading) * innerWidth / arenaWidth
      ) - tipAngle;
      function draw(now: number) {
        const t = snap || !placed ? 1 : Math.min(1, Math.max(0, (now - start) / tick));
        x = x0 + (tx - x0) * t;
        y = y0 + (ty - y0) * t;
        tag.style.transform = `translate3d(${x}px,${y}px,0)`;
        tag.style.setProperty("--x", x + "px");
        tag.classList.toggle("below", y < 28 + size * 13);
        cursor.style.transform = `translate3d(${x - 12}px,${y - 12}px,0) rotate(${angle}rad) scale(${size})`;
        if (t < 1) frame = requestAnimationFrame(draw);
      }
      draw(start);
      placed = true;
    },
    team(index: number) {
      cursor.dataset.team = String(index);
    },
    remove() {
      cancelAnimationFrame(frame);
      cursor.remove();
    },
  };
}
