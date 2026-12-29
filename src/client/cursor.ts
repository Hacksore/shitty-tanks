// Exact overdamped spring solution so timing stays consistent across refresh rates.
function spring(stiffness: number, damping: number, initial = 0) {
  const mass = 0.1;
  const gap = Math.sqrt(damping ** 2 - 4 * mass * stiffness);
  const slow = (-damping + gap) / (2 * mass);
  const fast = (-damping - gap) / (2 * mass);
  return {
    value: initial, target: initial, velocity: 0,
    step(dt: number) {
      const offset = this.value - this.target;
      const a = (this.velocity - fast * offset) / (slow - fast);
      const s = a * Math.exp(slow * dt);
      const f = (offset - a) * Math.exp(fast * dt);
      this.value = this.target + s + f;
      this.velocity = slow * s + fast * f;
      if (Math.abs(s + f) < 0.001 && Math.abs(this.velocity) < 0.01) {
        this.value = this.target;
        this.velocity = 0;
      }
      return this.value !== this.target || this.velocity !== 0;
    }
  };
}

export function createCursor(windows: boolean, size: number, local = false) {
  const template = document.querySelector("template")!;
  const cursor = template.content.querySelector("svg")!.cloneNode(true) as SVGSVGElement;
  cursor.querySelector(windows ? ".mac" : ".win")!.remove();
  cursor.classList.toggle("local", local);
  document.body.append(cursor);

  const x = spring(1000, 60);
  const y = spring(1000, 60);
  const angle = spring(300, 60);
  const tipAngle = windows ? Math.atan2(-10, -4) : Math.atan2(-8.2, -3);
  let frame = 0;
  let lastFrame = 0;
  let lastMove = 0;
  let compare = false;

  function draw() {
    if (compare) {
      const offset = x.target > innerWidth - 48 ? -32 : 32;
      cursor.style.transform = `translate3d(${x.target + offset - 7}px, ${y.target - 2}px, 0) scale(${size})`;
    } else {
      cursor.style.transform = `translate3d(${x.value - 12}px, ${y.value - 12}px, 0)
        rotate(${angle.value}rad) scale(${size})`;
    }
  }

  function animate(now: number) {
    const dt = Math.max(0, now - lastFrame) / 1000;
    lastFrame = now;
    const movingX = x.step(dt);
    const movingY = y.step(dt);
    frame = angle.step(dt) || movingX || movingY ? requestAnimationFrame(animate) : 0;
    draw();
  }

  return {
    move(px: number, py: number, snap = false) {
      const now = performance.now();
      cursor.style.display = "block";
      if (!lastMove || snap) {
        x.value = x.target = px;
        y.value = y.target = py;
        x.velocity = y.velocity = angle.velocity = angle.value = angle.target = 0;
        draw();
      } else {
        const dx = px - x.target;
        const dy = py - y.target;
        if (Math.hypot(dx, dy) / Math.min(32, Math.max(1, now - lastMove)) > 0.1) {
          const delta = Math.atan2(dy, dx) - tipAngle - angle.target;
          angle.target += Math.atan2(Math.sin(delta), Math.cos(delta));
        }
        x.target = px;
        y.target = py;
        if (!frame) {
          lastFrame = now;
          frame = requestAnimationFrame(animate);
        }
      }
      lastMove = now;
    },
    team(index: number) {
      cursor.dataset.team = String(index);
    },
    compare(enabled: boolean) {
      compare = enabled;
      draw();
    },
    remove() {
      cancelAnimationFrame(frame);
      cursor.remove();
    },
  };
}
