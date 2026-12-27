// 전시장에서 손, 마우스, 키보드로 차를 돌리고 확대한다. 끌지 않고 누르면 onTap, 마우스가 지나가면 onHover를 부른다.
import { clamp } from "./motion.js";

export function bindPointer(canvas, stage, { active, onTap, onHover }) {
  const points = new Map();
  let speed = { x: 0, y: 0, at: 0 };
  let travel = 0;
  let spread = 0;
  let hover = 0;

  const ready = () => active() && stage.rig.view;
  const center = () => {
    const list = [...points.values()];
    return { x: list.reduce((sum, p) => sum + p.x, 0) / list.length, y: list.reduce((sum, p) => sum + p.y, 0) / list.length };
  };
  const gap = () => {
    const [a, b] = [...points.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button || !ready()) return;
    canvas.setPointerCapture(event.pointerId);
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (points.size === 1) travel = 0;
    if (points.size === 2) spread = gap();
    speed = { x: 0, y: 0, at: event.timeStamp };
    stage.rig.grab();
    stage.wake();
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!points.has(event.pointerId)) {
      if (event.pointerType !== "mouse" || hover || !ready()) return;
      // 한 화면에 한 번만 잰다.
      hover = requestAnimationFrame(() => {
        hover = 0;
        if (ready()) onHover(event.clientX, event.clientY);
      });
      return;
    }
    const before = center();
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!ready()) return;
    const after = center();
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    travel += Math.hypot(dx, dy);
    stage.rig.drag(dx, dy);
    const span = Math.max(1, event.timeStamp - speed.at);
    const blend = Math.min(1, span / 40);
    speed.x += ((dx / span) * 1000 - speed.x) * blend;
    speed.y += ((dy / span) * 1000 - speed.y) * blend;
    speed.at = event.timeStamp;
    if (points.size === 2) {
      const next = gap();
      if (spread) stage.rig.scale(spread / next);
      spread = next;
    }
    stage.wake();
  });

  const end = (event) => {
    if (!points.delete(event.pointerId)) return;
    spread = 0;
    if (points.size) return;
    const still = event.timeStamp - speed.at > 70 || stage.calm.matches || !ready();
    stage.rig.release(still ? 0 : speed.x, still ? 0 : speed.y);
    if (event.type === "pointerup" && travel < 6 && ready()) onTap(event.clientX, event.clientY);
    stage.wake();
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);

  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    if (!ready()) return;
    const step = event.deltaMode ? event.deltaY * 16 : event.deltaY;
    stage.rig.scale(Math.exp(clamp(step, -60, 60) * (event.ctrlKey ? 0.01 : 0.0022)));
    stage.wake();
  }, { passive: false });

  canvas.addEventListener("keydown", (event) => {
    if (!ready()) return;
    const move = { ArrowLeft: [-420, 0], ArrowRight: [420, 0], ArrowUp: [0, -260], ArrowDown: [0, 260] }[event.key];
    if (move) stage.rig.release(...move);
    else if (event.key === "+" || event.key === "=") stage.rig.scale(0.86);
    else if (event.key === "-") stage.rig.scale(1.16);
    else return;
    event.preventDefault();
    stage.wake();
  });
}
