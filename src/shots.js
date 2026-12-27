// 다시 보기의 카메라 자리. 한 바퀴를 미리 훑어 어느 때에 어느 카메라로 볼지 정해 둔다.
import { along, lasts } from "./lap.js";
import { clamp, mix, wrap } from "./motion.js";

const ORDER = ["side", "lead", "side", "wheel", "side", "crane", "side", "seat", "side", "chase"];
const HOLD = { lead: 3.2, wheel: 2.8, crane: 3.6, seat: 3.4, chase: 3 }; // 한 번에 보여 주는 시간(초)
const LONGEST = 5.2; // 길가 카메라가 한 번에 따라가는 시간

// 길을 따라 along만큼 간 곳에서 왼쪽으로 across, 위로 up만큼 떨어진 자리
export function place({ line, length }, distance, across, up) {
  const count = line.length;
  const at = (((distance / length) * count) % count + count) % count;
  const a = line[Math.floor(at)];
  const b = line[(Math.floor(at) + 1) % count];
  const t = at % 1;
  const heading = a.heading + wrap(b.heading - a.heading) * t;
  return { x: mix(a.x, b.x, t) + Math.cos(heading) * across, y: mix(a.y, b.y, t) + up, z: mix(a.z, b.z, t) - Math.sin(heading) * across, heading };
}

// 카메라에서 차까지 벽이나 비탈, 언덕마루에 가리지 않는지
function sees(course, eye, { x, z }, y) {
  for (const t of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) {
    const on = course.route.find(mix(eye.x, x, t), mix(eye.z, z, t));
    if (Math.abs(on.across) > Math.min(course.wall(on, Math.sign(on.across) || 1), course.route.half + 2.6) + 0.1) return false;
    if (mix(eye.y, y + 0.7, t) < on.y + 0.2) return false;
  }
  return true;
}

// start부터 보여 줄 수 있는 길가 자리 가운데 차를 가장 오래 볼 수 있는 곳
function tripod(course, path, start, end) {
  const { route } = course;
  let best = null;
  for (const lead of [1.7, 2.2, 2.7, 3.2, 3.7]) {
    const pass = along(path, Math.min(start + lead, end - 0.2));
    if (!pass) continue;
    const on = route.find(pass.x, pass.z);
    for (const side of [1, -1]) {
      const across = side * (Math.min(route.half + 0.45, course.wall(on, side) - 0.35));
      if (Math.abs(on.across - across) < 2.1) continue; // 차에 치일 만큼 가까운 자리
      const eye = place(route, on.along, across, side * on.bend > 0 ? 0.75 : 1.15);
      let to = start;
      for (; to < Math.min(end, start + LONGEST); to += 0.2) {
        const car = along(path, to);
        const far = Math.hypot(car.x - eye.x, car.z - eye.z);
        if (far > (to < start + lead ? 95 : 42)) break;
        if (!sees(course, eye, car, route.find(car.x, car.z).y)) break;
      }
      const long = to - start;
      if (long > 2 && long > lead + 0.5 && (!best || long > best.long)) best = { kind: "side", eye, long };
    }
  }
  return best;
}

// 보여 줄 순서대로 { kind, from, to, … }. ran은 결승선을 지난 때(초)
export function plan(course, path, ran) {
  const { route } = course;
  const end = lasts(path);
  const last = Math.max(3, ran - 2.7); // 마지막은 결승선 너머에서 들어오는 차를 본다
  const shots = [{ kind: "side", from: 0, to: 2.6, eye: place(route, 8.5, -route.half * 0.62, 0.6) }];
  let turn = 0;
  while (shots.at(-1).to < last - 0.6) {
    const from = shots.at(-1).to;
    const kind = ORDER[turn % ORDER.length];
    turn += 1;
    const found = kind === "side" ? tripod(course, path, from, last) : { kind, long: HOLD[kind] };
    if (!found) continue;
    const to = Math.min(last, from + found.long);
    const { x, z } = along(path, (from + to) / 2);
    // 차 옆에 붙는 카메라는 길 가운데 쪽에 단다
    shots.push({ ...found, from, to, side: -Math.sign(route.find(x, z).across) || 1 });
  }
  shots.at(-1).to = last;
  shots.push({ kind: "side", from: last, to: end, eye: place(route, 11, route.half * 0.55, 0.7), final: true });
  return shots;
}

// 카메라의 자리(eye)와 바라보는 곳(at), 화각. car는 { x, y, z, heading, along, across, size, axles }
export function frame(shot, course, car, { width, height }) {
  const { route } = course;
  const tall = width < height;
  const aspect = width / height;
  const cos = Math.cos(car.heading), sin = Math.sin(car.heading);
  const near = (left, up, ahead) => ({ x: car.x + cos * left + sin * ahead, y: car.y + up, z: car.z - sin * left + cos * ahead });
  const middle = near(0, car.size[1] * 0.45, 0);
  if (shot.kind === "side") {
    // 멀리 있을 때는 당겨서, 지나갈 때는 넓게 잡는다
    const far = Math.max(2, Math.hypot(middle.x - shot.eye.x, middle.z - shot.eye.z));
    const wide = tall ? 5.6 + far * 0.03 : 9 + far * 0.07;
    return { eye: shot.eye, at: middle, fov: clamp((Math.atan(wide / 2 / far / aspect) * 360) / Math.PI, 5, tall ? 74 : 58), pan: 16 };
  }
  if (shot.kind === "lead") return { eye: place(route, car.along + 8.2, car.across * 0.4, 0.6), at: middle, fov: tall ? 50 : 32 };
  if (shot.kind === "chase") return { eye: place(route, car.along - 7.4, car.across * 0.5, 0.85), at: near(0, 0.7, 2), fov: tall ? 58 : 42 };
  if (shot.kind === "crane") return { eye: place(route, car.along - 15, car.across * 0.3, 6.4), at: near(0, 0.2, 4), fov: tall ? 52 : 38 };
  const side = shot.side * (car.size[0] / 2);
  return { eye: near(side + shot.side * 0.5, 0.52, car.axles.rear - 0.7), at: near(side + shot.side * 0.06, 0.42, car.axles.front + 0.6), fov: tall ? 72 : 50, fixed: true };
}
