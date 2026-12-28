// 카메라 하나를 스프링으로 움직인다. 입력을 잠그는 구간이 없어서 이동 중에도 언제든 방향을 바꿀 수 있다.
import { clamp, ease, moving, spring, wrap } from "./motion.js";

const KEYS = ["az", "pol", "dist", "x", "y", "z", "fov", "shift", "slide"];

// 바라보는 점(x, y, z) 둘레의 각도와 거리로 카메라를 놓는다. shift와 slide는 글자가 가린 만큼 화면을 위와 옆으로 미는 비율
export function aim(camera, { az, pol, dist, x, y, z, fov, shift, slide = 0 }, { width, height }) {
  const flat = dist * Math.sin(pol);
  camera.position.set(x + flat * Math.sin(az), y + dist * Math.cos(pol), z + flat * Math.cos(az));
  camera.lookAt(x, y, z);
  camera.fov = fov;
  camera.setViewOffset(width, height, slide * width, shift * height, width, height);
}

export class Rig {
  constructor(camera) {
    this.camera = camera;
    this.now = { az: 0.7, pol: 1.36, dist: 9, x: 0, y: 0.6, z: 0, fov: 28, shift: 0, slide: 0 };
    this.vel = Object.fromEntries(KEYS.map((key) => [key, 0]));
    this.goal = { ...this.now };
    this.zoom = 1;
    this.view = null;
    this.size = [2, 1.3, 4.4];
    this.berth = { x: 0, y: 0, z: 0, heading: 0, clear: null }; // 전시하는 자리와 거기에서 쓰는 clear
    this.home = this.berth; // 차가 서 있는 자리. 나머지 값은 모두 여기에서 잰다
    this.clear = null; // 카메라가 벽이나 비탈에 묻히지 않게 고쳐 주는 함수(land.js)
    this.frame = { width: 1, height: 1, top: 0, bottom: 0 };
    this.pending = { x: 0, y: 0 };
    this.fling = { x: 0, y: 0 };
    this.dragging = false;
    this.spinOn = false;
    this.spinSpeed = 0;
    this.quietUntil = 0;
  }

  // 화면에서 글자가 차지하지 않는 영역에 차가 꽉 차도록 거리를 구한다.
  fitDistance(az, pol, fov) {
    const { width, height, top, bottom, side = 0 } = this.frame;
    const half = Math.tan((fov * Math.PI) / 360);
    const free = Math.max(0.3, (height - top - bottom) / height);
    const limitX = half * ((width - side * 2) / height) * 0.96;
    const limitY = half * free * 0.92;
    const sinA = Math.sin(az), cosA = Math.cos(az), sinP = Math.sin(pol), cosP = Math.cos(pol);
    const [wide, high, long] = this.size;
    let need = 0;
    for (let i = 0; i < 8; i += 1) {
      const px = (i & 1 ? 0.47 : -0.47) * wide - this.now.x;
      const py = (i & 2 ? high : 0) - this.now.y;
      const pz = (i & 4 ? 0.48 : -0.48) * long - this.now.z;
      const side = px * cosA - pz * sinA;
      const flat = px * sinA + pz * cosA;
      const depth = flat * sinP + py * cosP;
      const up = py * sinP - flat * cosP;
      need = Math.max(need, Math.abs(side) / limitX + depth, Math.abs(up) / limitY + depth);
    }
    return need;
  }

  setFrame(frame) {
    this.frame = frame;
    this.camera.aspect = frame.width / frame.height;
  }

  setView(base, { snap = false } = {}) {
    const portrait = this.frame.width < this.frame.height;
    const view = portrait && base.portrait ? { ...base, ...base.portrait } : base;
    this.view = view;
    this.zoom = 1;
    this.fling.x = this.fling.y = 0;
    this.goal.az = this.now.az + wrap(view.az - this.now.az);
    this.goal.pol = view.pol;
    [this.goal.x, this.goal.y, this.goal.z] = view.target;
    if (snap) this.snap();
  }

  snap() {
    this.spinSpeed = 0;
    this.resolve();
    for (const key of KEYS) {
      this.now[key] = this.goal[key];
      this.vel[key] = 0;
    }
    this.resolve();
    this.now.dist = this.goal.dist;
    this.apply();
  }

  // 고정 목표가 아니라 지금 각도에 따라 달라지는 목표를 매 프레임 계산한다.
  resolve() {
    const { view, frame } = this;
    this.goal.fov = view.fov;
    if (view.look) {
      this.goal.fov *= this.zoom;
      this.goal.dist = 0.02;
      this.goal.shift = this.goal.slide = 0;
    } else {
      this.goal.shift = (frame.bottom - frame.top) / 2 / frame.height;
      this.goal.slide = (frame.slide ?? 0) / frame.width;
      this.goal.dist = view.dist
        ? view.dist * this.zoom * Math.max(1, 0.8 / (frame.width / frame.height))
        : this.fitDistance(this.now.az, this.now.pol, this.goal.fov) * this.zoom;
    }
  }

  drag(dx, dy) {
    this.pending.x += dx;
    this.pending.y += dy;
  }

  scale(factor) {
    const [lo, hi] = this.view.zoom;
    this.zoom = clamp(this.zoom * factor, lo, hi);
  }

  release(vx, vy) {
    this.dragging = false;
    this.fling.x = clamp(vx, -2400, 2400);
    this.fling.y = clamp(vy, -2400, 2400);
    this.quietUntil = performance.now() + 1100;
  }

  grab() {
    this.dragging = true;
    this.fling.x = this.fling.y = 0;
  }

  turn(dx, dy) {
    const { view } = this;
    const gain = (view.look ? -0.0034 : 0.0058) * (view.look ? this.now.fov / 60 : 1);
    const az = -dx * gain;
    let pol = -dy * gain;
    const nextPol = clamp(this.now.pol + pol, view.polRange[0], view.polRange[1]);
    pol = nextPol - this.now.pol;
    this.now.pol += pol;
    this.goal.pol = this.now.pol;
    if (view.azRange) {
      const from = wrap(this.now.az - view.az);
      const to = clamp(from + az, view.azRange[0], view.azRange[1]);
      this.now.az += to - from;
    } else {
      this.now.az += az;
    }
    this.goal.az = this.now.az;
    this.vel.az = this.vel.pol = 0;
  }

  // 아직 움직이는 중이면 true. false면 다음 프레임을 그리지 않아도 된다.
  step(dt) {
    let alive = false;

    if (this.pending.x || this.pending.y) {
      this.turn(this.pending.x, this.pending.y);
      this.pending.x = this.pending.y = 0;
      alive = true;
    }
    if (!this.dragging && Math.hypot(this.fling.x, this.fling.y) > 4) {
      this.turn(this.fling.x * dt, this.fling.y * dt);
      const decay = Math.exp(-4.2 * dt);
      this.fling.x *= decay;
      this.fling.y *= decay;
      alive = true;
    }

    const spinning = this.spinOn && this.view.spin;
    const rest = this.dragging || performance.now() < this.quietUntil;
    this.spinSpeed += ((spinning && !rest ? 0.27 : 0) - this.spinSpeed) * ease(2.6, dt);
    if (Math.abs(this.spinSpeed) > 1e-4) {
      this.now.az += this.spinSpeed * dt;
      this.goal.az += this.spinSpeed * dt;
    }
    alive ||= spinning || this.dragging || Math.abs(this.spinSpeed) > 1e-3;

    this.resolve();
    for (const key of KEYS) {
      const omega = key === "dist" || key === "fov" ? 6.4 : 5.4;
      spring(this, key, this.goal[key], omega, dt);
      alive ||= moving(this, key, this.goal[key]);
    }
    this.apply();
    return alive;
  }

  // 전시하는 자리(null)나 길 위의 다른 자리로 옮긴다.
  move(home, clear = null) {
    this.home = home ?? this.berth;
    this.clear = home ? clear : this.berth.clear;
  }

  apply() {
    const { home, now } = this;
    const sin = Math.sin(home.heading), cos = Math.cos(home.heading);
    const look = { ...now, az: now.az + home.heading, x: home.x + now.x * cos + now.z * sin, y: home.y + now.y, z: home.z - now.x * sin + now.z * cos };
    aim(this.camera, this.clear ? this.clear(look, this.view.widest) : look, this.frame);
  }
}
